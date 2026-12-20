"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Props = {
  accessToken: string;
  sessionId: string;
  userId: string;
};

type SignalMessage = {
  type: "offer" | "answer" | "ice-candidate";
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSessionDescription(
  value: unknown
): value is RTCSessionDescriptionInit {
  return (
    isRecord(value) &&
    (value.type === "offer" || value.type === "answer") &&
    (value.sdp === undefined || typeof value.sdp === "string")
  );
}

function isIceCandidate(value: unknown): value is RTCIceCandidateInit {
  return (
    isRecord(value) &&
    (typeof value.candidate === "string" || value.candidate === null)
  );
}

export default function VideoCall({ accessToken, sessionId, userId }: Props) {
  const socketRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef(new Map<string, RTCPeerConnection>());
  const pendingCandidatesRef = useRef(
    new Map<string, RTCIceCandidateInit[]>()
  );
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [callState, setCallState] = useState("Not connected");
  const [connecting, setConnecting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  const stopCall = useCallback(() => {
    const socket = socketRef.current;
    socketRef.current = null;
    socket?.close();

    peerConnectionsRef.current.forEach((connection) => connection.close());
    peerConnectionsRef.current.clear();
    pendingCandidatesRef.current.clear();

    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setCallState("Call ended");
    setConnecting(false);
    setMuted(false);
    setCameraOff(false);
  }, []);

  useEffect(
    () => () => {
      socketRef.current?.close();
      peerConnectionsRef.current.forEach((connection) => connection.close());
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
    },
    []
  );

  const startCall = async () => {
    setError(null);
    setConnecting(true);
    setCallState("Requesting camera and microphone...");

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Video calling requires localhost or a secure HTTPS connection.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: true,
      });
      localStreamRef.current = stream;
      setLocalStream(stream);

      const apiUrl = process.env.NEXT_PUBLIC_API_URL;
      if (!apiUrl) {
        throw new Error("NEXT_PUBLIC_API_URL is not configured.");
      }

      const signalingUrl = new URL(
        `/api/session/${encodeURIComponent(sessionId)}/video`,
        apiUrl
      );
      signalingUrl.protocol =
        signalingUrl.protocol === "https:" ? "wss:" : "ws:";

      const socket = new WebSocket(signalingUrl);
      socketRef.current = socket;
      setCallState("Connecting to video service...");

      const sendSignal = (to: string, signal: SignalMessage) => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: "signal", to, signal }));
        }
      };

      const createPeerConnection = (peerId: string) => {
        const existing = peerConnectionsRef.current.get(peerId);
        if (existing) {
          return existing;
        }

        const connection = new RTCPeerConnection({
          iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        });
        const stream = localStreamRef.current;
        if (stream) {
          stream.getTracks().forEach((track) => connection.addTrack(track, stream));
        }
        connection.onicecandidate = (event) => {
          if (event.candidate) {
            sendSignal(peerId, {
              type: "ice-candidate",
              candidate: event.candidate.toJSON(),
            });
          }
        };
        connection.ontrack = (event) => {
          if (event.streams[0]) {
            setRemoteStream(event.streams[0]);
          }
        };
        connection.onconnectionstatechange = () => {
          if (connection.connectionState === "connected") {
            setCallState("Connected");
          } else if (connection.connectionState === "failed") {
            setCallState("Connection failed");
          }
        };

        peerConnectionsRef.current.set(peerId, connection);
        return connection;
      };

      const makeOffer = async (peerId: string) => {
        if (userId.localeCompare(peerId) >= 0) {
          return;
        }

        const connection = createPeerConnection(peerId);
        if (connection.signalingState !== "stable") {
          return;
        }

        const offer = await connection.createOffer();
        await connection.setLocalDescription(offer);
        const description = connection.localDescription?.toJSON();
        if (description) {
          sendSignal(peerId, { type: "offer", description });
        }
      };

      const flushCandidates = async (
        peerId: string,
        connection: RTCPeerConnection
      ) => {
        const candidates = pendingCandidatesRef.current.get(peerId) ?? [];
        pendingCandidatesRef.current.delete(peerId);
        for (const candidate of candidates) {
          await connection.addIceCandidate(candidate);
        }
      };

      const handleMessage = async (data: string) => {
        const message: unknown = JSON.parse(data);
        if (!isRecord(message)) {
          return;
        }

        if (message.type === "error") {
          setError(
            typeof message.message === "string"
              ? message.message
              : "Video call authentication failed."
          );
          socket.close();
          return;
        }

        if (message.type === "ready" && Array.isArray(message.peers)) {
          setCallState(
            message.peers.length > 0
              ? "Connecting to participant..."
              : "Waiting for the other participant..."
          );
          for (const peerId of message.peers) {
            if (typeof peerId === "string") {
              await makeOffer(peerId);
            }
          }
          return;
        }

        if (message.type === "peer-joined" && typeof message.peerId === "string") {
          setCallState("Connecting to participant...");
          await makeOffer(message.peerId);
          return;
        }

        if (message.type === "peer-left" && typeof message.peerId === "string") {
          peerConnectionsRef.current.get(message.peerId)?.close();
          peerConnectionsRef.current.delete(message.peerId);
          pendingCandidatesRef.current.delete(message.peerId);
          setRemoteStream(null);
          setCallState("The other participant left the call.");
          return;
        }

        if (
          message.type !== "signal" ||
          typeof message.from !== "string" ||
          !isRecord(message.signal)
        ) {
          return;
        }

        const peerId = message.from;
        const signal = message.signal;
        const connection = createPeerConnection(peerId);

        if (
          signal.type === "offer" &&
          isSessionDescription(signal.description)
        ) {
          await connection.setRemoteDescription(signal.description);
          await flushCandidates(peerId, connection);
          const answer = await connection.createAnswer();
          await connection.setLocalDescription(answer);
          const description = connection.localDescription?.toJSON();
          if (description) {
            sendSignal(peerId, { type: "answer", description });
          }
        } else if (
          signal.type === "answer" &&
          isSessionDescription(signal.description)
        ) {
          await connection.setRemoteDescription(signal.description);
          await flushCandidates(peerId, connection);
        } else if (
          signal.type === "ice-candidate" &&
          isIceCandidate(signal.candidate)
        ) {
          if (connection.remoteDescription) {
            await connection.addIceCandidate(signal.candidate);
          } else {
            const candidates =
              pendingCandidatesRef.current.get(peerId) ?? [];
            candidates.push(signal.candidate);
            pendingCandidatesRef.current.set(peerId, candidates);
          }
        }
      };

      socket.onopen = () => {
        socket.send(JSON.stringify({ type: "auth", token: accessToken }));
      };
      socket.onmessage = (event) => {
        void handleMessage(event.data).catch((cause: unknown) => {
          setError(
            cause instanceof Error
              ? `Video call failed: ${cause.message}`
              : "Video call failed."
          );
        });
      };
      socket.onerror = () => {
        setError("Could not connect to video signaling. Check that the backend is running.");
        setConnecting(false);
      };
      socket.onclose = () => {
        if (socketRef.current === socket) {
          socketRef.current = null;
          setConnecting(false);
          if (localStreamRef.current) {
            setCallState("Disconnected");
          }
        }
      };
    } catch (cause: unknown) {
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
      setConnecting(false);
      setCallState("Not connected");
      setError(
        cause instanceof Error ? cause.message : "Could not start video call."
      );
    }
  };

  const toggleMicrophone = () => {
    const nextMuted = !muted;
    localStreamRef.current
      ?.getAudioTracks()
      .forEach((track) => (track.enabled = !nextMuted));
    setMuted(nextMuted);
  };

  const toggleCamera = () => {
    const nextCameraOff = !cameraOff;
    localStreamRef.current
      ?.getVideoTracks()
      .forEach((track) => (track.enabled = !nextCameraOff));
    setCameraOff(nextCameraOff);
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Video call</h2>
        <span className="text-xs text-gray-500">{callState}</span>
      </div>

      <div className="relative aspect-video overflow-hidden rounded bg-gray-950">
        {remoteStream ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center px-4 text-center text-sm text-gray-300">
            Start a call and wait for the other participant.
          </div>
        )}
        {localStream && (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="absolute bottom-2 right-2 aspect-video w-1/3 rounded border border-white/50 object-cover"
          />
        )}
      </div>

      {error && (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {!localStream ? (
        <button
          type="button"
          onClick={startCall}
          disabled={connecting}
          className="w-full rounded bg-black px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {connecting ? "Starting..." : "Start video call"}
        </button>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={toggleMicrophone}
            className="rounded border px-2 py-2 text-xs"
          >
            {muted ? "Unmute" : "Mute"}
          </button>
          <button
            type="button"
            onClick={toggleCamera}
            className="rounded border px-2 py-2 text-xs"
          >
            {cameraOff ? "Camera on" : "Camera off"}
          </button>
          <button
            type="button"
            onClick={stopCall}
            className="rounded bg-red-600 px-2 py-2 text-xs text-white"
          >
            Leave
          </button>
        </div>
      )}
    </section>
  );
}

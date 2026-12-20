"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

type UserProfile = {
  id: string;
  email: string;
  role: "student" | "mentor" | string;
};

type Participant = {
  id: string;
  email: string;
  role: "student" | "mentor";
};

const isParticipant = (value: unknown): value is Participant =>
  typeof value === "object" &&
  value !== null &&
  "id" in value &&
  typeof value.id === "string" &&
  "email" in value &&
  typeof value.email === "string" &&
  "role" in value &&
  (value.role === "student" || value.role === "mentor");

export default function DashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [otherUserId, setOtherUserId] = useState("");
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const loadProfile = async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const session = sessionData.session;

      if (!session) {
        router.push("/login");
        return;
      }

      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/me`, {
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        });

        if (!res.ok) {
          throw new Error(`Failed to load profile (${res.status})`);
        }

        const userData: UserProfile = await res.json();
        setProfile(userData);

        const participantsRes = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/api/users/participants`,
          {
            headers: {
              Authorization: `Bearer ${session.access_token}`,
            },
          }
        );
        if (!participantsRes.ok) {
          throw new Error(`Failed to load participants (${participantsRes.status})`);
        }

        const participantsBody: unknown = await participantsRes.json();
        if (
          typeof participantsBody !== "object" ||
          participantsBody === null ||
          !("participants" in participantsBody) ||
          !Array.isArray(participantsBody.participants) ||
          !participantsBody.participants.every(isParticipant)
        ) {
          throw new Error("The backend returned an invalid participant list.");
        }
        setParticipants(participantsBody.participants);
      } catch (err: unknown) {
        setProfile({
          id: session.user.id,
          email: session.user.email ?? "",
          role: session.user.user_metadata?.role ?? "student",
        });
        setError(
          err instanceof Error
            ? `Backend offline (${err.message}) — showing Supabase session info.`
            : "Backend offline — showing Supabase session info."
        );
      } finally {
        setLoading(false);
      }
    };

    loadProfile();
  }, [router]);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  const handleOpenRoom = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const room = sessionId.trim();
    if (!/^\d+$/.test(room)) {
      setError("Enter the numeric session ID shown for the session.");
      return;
    }
    router.push(`/sessions/${room}`);
  };

  if (loading) {
    return <div className="p-8 text-center">Loading dashboard...</div>;
  }

  const handleCreateSession = async () => {
    setError(null);

    if (!otherUserId.trim()) {
      setError("Enter the other participant's user ID.");
      return;
    }

    setCreating(true);

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();
      if (sessionError) {
        throw sessionError;
      }

      const token = sessionData.session?.access_token;
      if (!token) {
        router.push("/login");
        return;
      }

      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/sessions/create`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            other_user_id: otherUserId.trim(),
            status: "active",
          }),
        }
      );

      if (!res.ok) {
        const errorBody: unknown = await res.json();
        let detail = `Failed to create session (${res.status})`;
        if (typeof errorBody === "object" && errorBody !== null && "detail" in errorBody) {
          if (typeof errorBody.detail === "string") {
            detail = errorBody.detail;
          } else if (Array.isArray(errorBody.detail)) {
            detail = errorBody.detail
              .map((item) => {
                if (
                  typeof item === "object" &&
                  item !== null &&
                  "msg" in item &&
                  typeof item.msg === "string"
                ) {
                  return item.msg;
                }
                return null;
              })
              .filter((message): message is string => message !== null)
              .join("; ") || detail;
          }
        }
        throw new Error(detail);
      }

      const created: unknown = await res.json();
      if (
        typeof created !== "object" ||
        created === null ||
        !("session" in created) ||
        typeof created.session !== "object" ||
        created.session === null ||
        !("id" in created.session) ||
        (typeof created.session.id !== "string" &&
          typeof created.session.id !== "number")
      ) {
        throw new Error("Session was created, but the API did not return its ID.");
      }

      router.push(`/sessions/${encodeURIComponent(String(created.session.id))}`);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Could not create session."
      );
    } finally {
      setCreating(false);
    }
  };
  return (
    <div className="max-w-xl mx-auto mt-12 p-6 border rounded-lg space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <button
          type="button"
          onClick={handleSignOut}
          className="border px-3 py-1.5 rounded text-sm hover:bg-gray-100"
        >
          Sign Out
        </button>
      </div>

      {error && (
        <p className="text-amber-700 bg-amber-50 p-2 rounded text-sm">{error}</p>
      )}

      {profile && (
        <div className="bg-gray-50 p-4 rounded space-y-1 text-sm">
          <p>
            <span className="font-medium">Email:</span> {profile.email}
          </p>
          <p>
            <span className="font-medium">Role:</span>{" "}
            <span className="uppercase font-semibold">{profile.role}</span>
          </p>
          <p className="text-xs text-gray-500 break-all">
            <span className="font-medium">User ID:</span> {profile.id}
          </p>
        </div>
      )}

      <div className="border-t pt-4 space-y-2">
        <h2 className="text-lg font-medium">Start a New Session</h2>
        <label htmlFor="other-user-id" className="block text-sm font-medium">
        Select the other participant
        </label>
        <select
        id="other-user-id"
        required
        value={otherUserId}
        onChange={(e) => setOtherUserId(e.target.value)}
        disabled={participants.length === 0}
        className="w-full border p-2 rounded bg-white"
        >
        <option value="">Choose a mentor or student</option>
        {participants.map((participant) => (
          <option key={participant.id} value={participant.id}>
            {participant.email} ({participant.role})
          </option>
        ))}
        </select>
        {participants.length === 0 && (
        <p className="text-sm text-gray-500">
          No other participant with the opposite role is available.
        </p>
        )}
        <button
          type="button"
          onClick={handleCreateSession}
        disabled={creating || participants.length === 0}
          className="w-full bg-black text-white py-2 rounded font-medium disabled:opacity-50"
        >
          {creating ? "Creating session..." : "Create Session"}
        </button>
      </div>

      <form onSubmit={handleOpenRoom} className="space-y-3 border-t pt-4">
        <h2 className="text-lg font-medium">Join Session Room</h2>
        <input
          type="text"
          inputMode="numeric"
          placeholder="Enter numeric Session ID"
          value={sessionId}
          onChange={(e) => setSessionId(e.target.value)}
          className="w-full border p-2 rounded"
        />
        <button
          type="submit"
          className="w-full bg-black text-white py-2 rounded font-medium"
        >
          Enter Session
        </button>
      </form>
    </div>
  );
}

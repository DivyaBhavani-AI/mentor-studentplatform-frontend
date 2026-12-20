"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { editor as MonacoEditor } from "monaco-editor";
import { createBrowserClient } from "@supabase/ssr";
import VideoCall from "./video-call";

const Editor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => <p className="p-6 text-gray-500">Loading editor...</p>,
});

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

type Props = {
  sessionId: string;
};

export default function SessionEditor({ sessionId }: Props) {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [editor, setEditor] = useState<MonacoEditor.IStandaloneCodeEditor | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const verifySession = async () => {
      const { data, error: authError } = await supabase.auth.getSession();
      if (authError) {
        throw authError;
      }

      const session = data.session;
      const accessToken = session?.access_token;
      if (!accessToken) {
        router.push("/login");
        return;
      }

      setAccessToken(accessToken);
      setUserId(session.user.id);

      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/session/${encodeURIComponent(sessionId)}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      if (!response.ok) {
        let detail = `Could not open session (${response.status})`;
        const body: unknown = await response.json();
        if (
          typeof body === "object" &&
          body !== null &&
          "detail" in body &&
          typeof body.detail === "string"
        ) {
          detail = body.detail;
        }
        throw new Error(detail);
      }

      if (!cancelled) {
        setAuthorized(true);
      }
    };

    verifySession()
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(
            cause instanceof Error ? cause.message : "Could not open session."
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [router, sessionId]);

  useEffect(() => {
    if (!authorized || !editor) {
      return;
    }

    let cancelled = false;
    let provider: { destroy: () => void } | undefined;
    let document: { destroy: () => void } | undefined;
    let binding: { destroy: () => void } | undefined;

    const connectCollaborativeEditor = async () => {
      const [yjs, webrtc, yMonaco] = await Promise.all([
        import("yjs"),
        import("y-webrtc"),
        import("y-monaco"),
      ]);

      if (cancelled) {
        return;
      }

      const yDoc = new yjs.Doc();
      const roomProvider = new webrtc.WebrtcProvider(
        `session-${sessionId}`,
        yDoc
      );
      const model = editor.getModel();
      if (!model) {
        roomProvider.destroy();
        yDoc.destroy();
        throw new Error("The Monaco editor model is unavailable.");
      }

      const monacoBinding = new yMonaco.MonacoBinding(
        yDoc.getText("monaco"),
        model,
        new Set([editor]),
        roomProvider.awareness
      );

      document = yDoc;
      provider = roomProvider;
      binding = monacoBinding;
    };

    connectCollaborativeEditor().catch((cause: unknown) => {
      if (!cancelled) {
        setError(
          cause instanceof Error
            ? `Could not connect collaborative editor: ${cause.message}`
            : "Could not connect collaborative editor."
        );
      }
    });

    return () => {
      cancelled = true;
      binding?.destroy();
      provider?.destroy();
      document?.destroy();
    };
  }, [authorized, editor, sessionId]);

  if (loading) {
    return <p className="p-8 text-center">Opening session...</p>;
  }

  if (error) {
    return (
      <main className="mx-auto mt-12 max-w-xl space-y-4 p-6">
        <h1 className="text-xl font-semibold">Unable to open session</h1>
        <p className="rounded bg-red-50 p-3 text-red-700">{error}</p>
        <button
          type="button"
          onClick={() => router.push("/dashboard")}
          className="rounded border px-4 py-2"
        >
          Back to dashboard
        </button>
      </main>
    );
  }

  if (!authorized) {
    return <p className="p-8 text-center">Redirecting to sign in...</p>;
  }

  return (
    <main className="flex h-screen min-h-0 flex-col">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <div>
          <h1 className="font-semibold">Collaborative Monaco Editor</h1>
          <p className="text-sm text-gray-500">Session {sessionId}</p>
        </div>
        <button
          type="button"
          onClick={() => router.push("/dashboard")}
          className="rounded border px-3 py-1.5 text-sm"
        >
          Dashboard
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <section className="min-h-0 min-w-0 flex-1">
          <Editor
            height="100%"
            defaultLanguage="javascript"
            theme="vs-dark"
            onMount={(instance) => setEditor(instance)}
          />
        </section>
        <aside className="max-h-[42vh] shrink-0 overflow-y-auto border-t p-3 md:max-h-none md:w-80 md:border-l md:border-t-0">
          {accessToken && userId && (
            <VideoCall
              accessToken={accessToken}
              sessionId={sessionId}
              userId={userId}
            />
          )}
        </aside>
      </div>
    </main>
  );
}

import { Suspense } from "react";
import SessionEditor from "./session-editor";

export default function SessionPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  return (
    <Suspense fallback={<p className="p-8 text-center">Opening session...</p>}>
      {params.then(({ sessionId }) => (
        <SessionEditor sessionId={decodeURIComponent(sessionId)} />
      ))}
    </Suspense>
  );
}

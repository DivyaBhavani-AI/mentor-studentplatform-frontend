"use client";
import { useState } from  "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {createBrowserClient} from "@supabase/ssr";

const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export default function LoginPage() {
    const router = useRouter();
    const [email,setEmail] =useState("");
    const [password, setPassword]=useState("");
    const[error, setError] = useState<string | null>(null);
    const [loading, setLoading]= useState(false);

    const handleLogin =async(e: React.FormEvent)=>{
        e.preventDefault();
        setError(null);
        setLoading(true);

       const { data, error: authError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (authError || !data.session) {
      setLoading(false);
      setError(authError?.message || "Invalid email or password");
      return;
    }

    // Optional: sync/fetch the user profile from FastAPI (/api/me) on login
    try {
      await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/me`, {
        headers: {
          Authorization: `Bearer ${data.session.access_token}`,
        },
      });
    } catch {
      // Ignore if backend isn't running yet; user is still signed in via Supabase
    }

    setLoading(false);
    router.push("/dashboard");
    router.refresh();
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-4">
      <h1 className="text-2xl font-semibold text-center">
        Mentor-Student Platform
      </h1>
      <form
        onSubmit={handleLogin}
        className="w-full max-w-sm space-y-4 border p-6 rounded-lg shadow-sm"
      >
        <h2 className="text-xl font-semibold text-center">Sign In</h2>

        {error && (
          <p className="text-red-600 text-sm bg-red-50 p-2 rounded">{error}</p>
        )}

        <div>
          <label className="block text-sm font-medium mb-1">Email</label>
          <input
            type="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full border p-2 rounded"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Password</label>
          <input
            type="password"
            required
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full border p-2 rounded"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-black text-white py-2 rounded font-medium disabled:opacity-50"
        >
          {loading ? "Signing in..." : "Login"}
        </button>

        <p className="text-sm text-center text-gray-600">
          Don't have an account?{" "}
          <Link href="/signup" className="text-black underline font-medium">
            Sign up
          </Link>
        </p>
      </form>
    </div>
  );
}
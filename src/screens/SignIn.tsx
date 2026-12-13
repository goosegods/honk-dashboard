import { Button } from "@/components/ui/button";

const messages: Record<string, string> = {
  denied: "Sign-in was cancelled. Please sign in again to continue.",
  failed: "Sign-in did not finish. Please sign in again.",
  unavailable: "Honkzero is not reachable. Please sign in again in a moment.",
};

export function SignIn({ error }: { error?: string }) {
  const reason = new URLSearchParams(window.location.search).get("signin");
  const message = (reason && messages[reason]) || error;
  return (
    <main className="flex min-h-screen flex-col items-start justify-center gap-4 p-6">
      <h1 className="text-lg font-semibold text-balance">Honk dashboard</h1>
      <p className="text-pretty text-muted-foreground">Sign in to Honkzero to see what is waiting on you and what is running.</p>
      {message && <p role="alert" className="text-failed">{message}</p>}
      <Button asChild>
        <a href="/auth/login">Sign in to Honkzero</a>
      </Button>
    </main>
  );
}

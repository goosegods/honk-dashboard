import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { setWebUrl } from "@/lib/config";
import { useAsync } from "@/lib/use-async";
import { Inbox } from "@/screens/Inbox";
import { Runs } from "@/screens/Runs";
import { SignIn } from "@/screens/SignIn";

const screens = { inbox: Inbox, runs: Runs };
type Screen = keyof typeof screens;

function currentScreen(): Screen {
  return window.location.hash === "#runs" ? "runs" : "inbox";
}

export function App() {
  const [screen, setScreen] = useState<Screen>(currentScreen);
  const [signedOut, setSignedOut] = useState(false);
  const session = useAsync(async () => {
    const response = await fetch("/auth/session");
    const body = (await response.json()) as { signed_in: boolean; honkzero_url: string };
    setWebUrl(body.honkzero_url);
    return body.signed_in;
  });

  useEffect(() => {
    const onHashChange = () => setScreen(currentScreen());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  if (session.loading) return <p className="p-6 text-muted-foreground">Loading…</p>;
  if (!session.data || signedOut) return <SignIn error={session.error} />;

  const Current = screens[screen];
  const signOut = async () => {
    await fetch("/auth/logout", { method: "POST" });
    setSignedOut(true);
  };

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:p-2">
        Skip to content
      </a>
      <header className="flex items-center gap-6 border-b border-border bg-card px-6 py-3">
        <span className="font-semibold">Honk dashboard</span>
        <nav aria-label="Screens" className="flex flex-1 gap-1">
          {(Object.keys(screens) as Screen[]).map((name) => (
            <a
              key={name}
              href={`#${name}`}
              aria-current={name === screen ? "page" : undefined}
              className="rounded-md px-3 py-1.5 capitalize outline-offset-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-waiting aria-[current=page]:bg-muted aria-[current=page]:font-medium"
            >
              {name}
            </a>
          ))}
        </nav>
        <Button variant="outline" size="sm" onClick={() => void signOut()}>
          Sign out
        </Button>
      </header>
      <main id="main" className="p-6">
        <Current onSignedOut={() => setSignedOut(true)} />
      </main>
    </div>
  );
}

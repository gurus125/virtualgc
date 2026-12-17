import Link from "next/link";

export default function Landing() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div>
        <h1 className="text-4xl font-black">🎮 Game Slot</h1>
        <p className="mt-3 text-white/70">Play the game remotely using your phone&apos;s camera. Join the queue, wait for your turn, and the host will guide you by voice.</p>
      </div>
      <ol className="card list-decimal space-y-1 pl-8 text-sm text-white/70">
        <li>Register with the code from the game staff.</li>
        <li>Open the login link we email you.</li>
        <li>Tap <b>Join game</b> and wait for your turn.</li>
        <li>Tap <b>I&apos;m ready</b>, allow the camera, and follow the instructions.</li>
      </ol>
      <div className="grid gap-3">
        <Link href="/register" className="btn btn-primary py-3 text-lg">Register</Link>
        <Link href="/login" className="btn btn-ghost py-3 text-lg">Log in</Link>
      </div>
      <Link href="/guide" className="text-center text-sm text-white/50 underline">How to hold your phone, lighting, permissions</Link>
    </main>
  );
}

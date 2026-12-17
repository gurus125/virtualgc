import Link from "next/link";

export const metadata = { title: "Candidate guide" };

const Item = ({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) => (
  <section className="card flex gap-3">
    <span className="text-2xl">{icon}</span>
    <div>
      <h2 className="font-semibold">{title}</h2>
      <div className="mt-1 space-y-1 text-sm text-white/70">{children}</div>
    </div>
  </section>
);

export default function GuidePage() {
  return (
    <main className="mx-auto max-w-md space-y-3 p-4 pb-10">
      <h1 className="text-2xl font-bold">How to play</h1>
      <Item icon="📱" title="Hold your phone">
        <p>Hold it upright at eye level, about an arm&apos;s length away, so your whole face is in the small preview.</p>
        <p>Rest your elbows on a table or lean the phone against something so it stays still.</p>
      </Item>
      <Item icon="💡" title="Lighting">
        <p>Face a window or a lamp. Avoid bright light behind you.</p>
        <p>Remove sunglasses, hats or masks that cover your face.</p>
      </Item>
      <Item icon="🎥" title="Camera and microphone">
        <p>When you tap <b>I&apos;m ready</b>, your phone asks for camera and microphone access. Tap <b>Allow</b>.</p>
        <p><b>iPhone (Safari):</b> if you tapped Don&apos;t Allow, tap <b>aA</b> in the address bar → Website Settings → allow Camera and Microphone.</p>
        <p><b>Android (Chrome):</b> tap the icon left of the address → Permissions → turn on Camera and Microphone.</p>
      </Item>
      <Item icon="🎧" title="Sound">
        <p>Use headphones if you can, so the host&apos;s voice doesn&apos;t echo. Turn the volume up.</p>
      </Item>
      <Item icon="📶" title="Connection">
        <p>Wi-Fi or a strong 4G/5G signal works best. Keep the page open and the screen on during your turn: if you switch apps or lock the phone, the connection may drop.</p>
      </Item>
      <Item icon="🗣️" title="During your turn">
        <p>You see the game screen and yourself in the corner. Follow the host&apos;s voice and the yellow instruction banner, like “Look left”.</p>
      </Item>
      <Link href="/lobby" className="btn btn-primary w-full">Back</Link>
    </main>
  );
}

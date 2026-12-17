import { ObsFeed } from "@/components/ObsFeed";

export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;

function num(v: unknown, d: number, max: number) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 16 && n <= max ? Math.round(n) : d;
}

export default async function ObsFeedPage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const token = typeof sp.token === "string" ? sp.token : "";
  return (
    <>
      <style>{`html,body{background:#000!important;margin:0;overflow:hidden}`}</style>
      <ObsFeed
        token={token}
        width={num(sp.w ?? sp.width, 1280, 3840)}
        height={num(sp.h ?? sp.height, 720, 2160)}
        mirror={sp.mirror === "1" || sp.mirror === "true"}
        placeholder={typeof sp.placeholder === "string" ? sp.placeholder : null}
      />
    </>
  );
}

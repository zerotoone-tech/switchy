import Link from "next/link";
import { Logo } from "@/components/Brand";

export default function Home() {
  return (
    <main className="center">
      <div className="home">
        <h1 className="home-logo">
          <Logo height={56} />
        </h1>
        <Link className="big-link" href="/camera">
          Use this phone as the camera
        </Link>
        <Link className="big-link" href="/watch">
          Watch
        </Link>
      </div>
    </main>
  );
}

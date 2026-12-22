import Link from "next/link";

export default function Home() {
  return (
    <main className="center">
      <div className="home">
        <h1>Switchy</h1>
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

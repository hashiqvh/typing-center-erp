"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main-content" className="workspace-picker">
      <h1>This workspace could not be opened.</h1>
      <p>
        Your access may have changed, the workspace may be suspended, or the
        service may be temporarily unavailable.
      </p>
      <button className="primary" onClick={reset}>
        Try again
      </button>{" "}
      <a href="/workspaces">Choose a workspace</a>
    </main>
  );
}

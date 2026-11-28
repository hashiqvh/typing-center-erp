"use client";
import { useEffect, useState } from "react";
export function PdfPreview({ src, title }: { src: string; title: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let blobUrl = "";
    setUrl("");
    setError(false);
    (async () => {
      try {
        let response = await fetch(src, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (response.status === 503) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          response = await fetch(src, {
            signal: controller.signal,
            cache: "no-store",
          });
        }
        if (!response.ok) throw new Error("PDF unavailable");
        blobUrl = URL.createObjectURL(await response.blob());
        if (!controller.signal.aborted) setUrl(blobUrl);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    })();
    return () => {
      controller.abort();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [src, attempt]);
  return (
    <div className="pdf-preview">
      {error ? (
        <div role="alert" className="empty">
          Unable to load PDF preview.{" "}
          <button
            type="button"
            className="secondary"
            onClick={() => setAttempt((a) => a + 1)}
          >
            Retry preview
          </button>
        </div>
      ) : url ? (
        <iframe
          src={`${url}#toolbar=0&navpanes=0&view=FitH&zoom=page-width`}
          title={title}
        />
      ) : (
        <p role="status" className="empty">
          Preparing PDF preview…
        </p>
      )}
    </div>
  );
}

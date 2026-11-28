"use client";
import { useState } from "react";
import QRCode from "qrcode";
import { setupMfa } from "@/app/auth-actions";
export function MfaSetup() {
  const [uri, setUri] = useState(""),
    [qr, setQr] = useState(""),
    [error, setError] = useState("");
  return (
    <div>
      {!uri ? (
        <button
          className="secondary"
          onClick={async () => {
            try {
              const value = await setupMfa();
              setUri(value);
              setQr(await QRCode.toDataURL(value));
            } catch {
              setError("Unable to start setup. Sign in again.");
            }
          }}
        >
          Set up authenticator
        </button>
      ) : (
        <>
          <img
            src={qr}
            alt="Scan this QR code with your authenticator app"
            width={200}
            height={200}
          />
          <details>
            <summary>Enter a setup key instead</summary>
            <code className="secret">
              {new URL(uri).searchParams.get("secret")}
            </code>
          </details>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

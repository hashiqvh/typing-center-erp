import Link from "next/link";
import { Layers3, ShieldCheck, ArrowRight } from "lucide-react";
export function AuthPage({
  title,
  description,
  children,
  tenantDomain = false,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  tenantDomain?: boolean;
}) {
  return (
    <main id="main-content" className="auth">
      <div className="auth-story">
        <Link href="/" className="auth-brand">
          <Layers3 /> counter.
        </Link>
        <div>
          <p className="eyebrow">A CLEARER WAY TO WORK</p>
          <h1>
            Every branch.
            <br />
            Every person.
            <br />
            <em>One workspace.</em>
          </h1>
          <p>
            The foundation for your typing center’s daily operations. Organized,
            connected, and built around your team.
          </p>
        </div>
        <span className="auth-foot">
          <ShieldCheck size={18} /> Separate workspaces. Shared possibilities.
        </span>
      </div>
      <div className="auth-body">
        <div className="auth-card">
          <p className="eyebrow">
            COUNTER ERP <ArrowRight size={14} />
          </p>
          <h2>{title}</h2>
          <p>{description}</p>
          {children}
          <div className="auth-links">
            <Link href="/login">Workspace sign-in</Link>
            {!tenantDomain && (
              <Link href="/platform/login">Platform sign-in</Link>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

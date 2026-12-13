import { useAdminSession } from './session';

export function AdminOverview() {
  const { state } = useAdminSession();
  const email = state.kind === 'signed-in' ? state.admin.email : '';

  return (
    <section>
      <h1 className="text-2xl font-bold text-ink">Super-Admin</h1>
      <p className="mt-2 text-ink-muted">Signed in as {email}.</p>
    </section>
  );
}

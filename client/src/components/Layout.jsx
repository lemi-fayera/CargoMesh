export function Layout({ children }) {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
              CM
            </div>
            <div>
              <span className="text-base font-semibold tracking-tight text-slate-900">
                CargoMesh
              </span>
              <p className="text-xs text-slate-500">
                B2B Freight Coordination &amp; Transportation Management
              </p>
            </div>
          </div>

          <span className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
            Foundation Preview
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-col gap-1 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>CargoMesh Engineering Foundation</span>
          <span>REST API v1 &bull; React + Express + MongoDB</span>
        </div>
      </footer>
    </div>
  );
}

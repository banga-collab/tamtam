export default function Loading() {
  const bar = "animate-pulse rounded bg-line/70";
  return (
    <div aria-busy aria-label="Chargement">
      <div className="mb-6 flex items-end justify-between">
        <div>
          <div className={`${bar} h-6 w-48`} />
          <div className={`${bar} mt-2 h-4 w-64`} />
        </div>
        <div className={`${bar} h-8 w-80`} />
      </div>
      <div className="mb-5 h-[92px] rounded-[10px] border border-line bg-surface" />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[92px] rounded-[10px] border border-line bg-surface p-5">
            <div className={`${bar} h-3 w-24`} />
            <div className={`${bar} mt-3 h-5 w-32`} />
          </div>
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_400px]">
        <div className="h-[340px] rounded-[10px] border border-line bg-surface" />
        <div className="h-[340px] rounded-[10px] border border-line bg-surface" />
      </div>
    </div>
  );
}

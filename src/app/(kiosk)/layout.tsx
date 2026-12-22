/** The customer tablet: full screen, nothing from the back office. */
export default function KioskLayout({ children }: LayoutProps<"/">) {
  return <div className="kiosk h-dvh overflow-hidden bg-[#f5f6fa] text-[#1d1a14] select-none">{children}</div>;
}

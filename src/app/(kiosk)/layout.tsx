/** The customer tablet: full screen, nothing from the back office. */
export default function KioskLayout({ children }: LayoutProps<"/">) {
  return <div className="kiosk h-dvh overflow-hidden bg-[#0b0b0a] text-[#f3ead8] select-none">{children}</div>;
}

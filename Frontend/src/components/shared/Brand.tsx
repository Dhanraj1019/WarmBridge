import logo from "../../assets/full_logo.png";

export function Brand({ light = false }: { light?: boolean }) {
  return (
    <span
      className={`inline-flex w-44 shrink-0 items-center rounded-md bg-card ${light ? "px-2" : ""}`}
    >
      <img
        className="block h-auto w-full"
        src={logo}
        alt="WarmBridge"
        width="2172"
        height="724"
      />
    </span>
  );
}

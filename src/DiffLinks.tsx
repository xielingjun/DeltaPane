import type { DiffLink } from "./linkGeometry.ts";
import "./diffLinks.css";

export function DiffLinks({
  links,
  selected,
}: {
  links: DiffLink[];
  selected: number;
}) {
  if (!links.length) return null;
  return (
    <svg className="df-links" aria-hidden="true" focusable="false">
      {links.map(({ index, kind, path }) => (
        <path
          key={kind + index}
          className={
            `df-link-${kind}` +
            (kind !== "move" && index === selected ? " is-selected" : "")
          }
          d={path}
        />
      ))}
    </svg>
  );
}

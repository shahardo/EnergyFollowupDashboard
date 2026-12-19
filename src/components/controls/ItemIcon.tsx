import { hasSectorIcon, SectorIcon } from '../optimize/SectorIcon';
import { hasSourceIcon, SourceIcon } from '../optimize/SourceIcon';
import { ColorSquare } from './inputs';

/** The glyph key of the groups that are not a single source or sector: supply categories and the final-energy carriers. */
const ALIASES: Record<string, string> = {
  electricity: 'importElectricity',
  fuels: 'importFossil',
  hydrogen: 'hydrogenImport',
  gasDirect: 'gas',
};

/**
 * The small icon in front of a row's name in the parameter panels: the line glyph of a supply source, supply category,
 * demand sector or carrier (looked up by key) on a light tile of the row's colour. A key with no glyph keeps the plain
 * colour square.
 */
export function ItemIcon({ iconKey, color }: { iconKey?: string; color: string }) {
  const key = iconKey ? (ALIASES[iconKey] ?? iconKey) : undefined;
  const sector = !!iconKey && hasSectorIcon(iconKey);
  if (!key || (!sector && !hasSourceIcon(key))) return <ColorSquare color={color} />;
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 22,
        height: 22,
        borderRadius: 7,
        flex: 'none',
        background: `color-mix(in srgb, ${color} 24%, var(--surface))`,
        color: `color-mix(in srgb, ${color} 70%, var(--ink))`,
      }}
    >
      {sector ? <SectorIcon sectorKey={iconKey!} size={15} /> : <SourceIcon sourceKey={key} size={15} />}
    </span>
  );
}

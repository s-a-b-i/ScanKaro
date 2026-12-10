/**
 * The OmniKit logo, drawn to match the app icon: a 2x2 "kit" of white tiles (three rounded
 * squares and one circle) on a blue tile. `bare` draws only the tiles, in `color`.
 */
import Svg, { Circle, Rect } from 'react-native-svg';

export const OMNI_BLUE = '#2563eb';

export function OmniLogo({ size = 40, bare = false, color = '#ffffff' }: { size?: number; bare?: boolean; color?: string }) {
  // Tiles inside a 100 x 100 box: the mark is 50 wide when on the tile, 100 when bare.
  const box = bare ? 100 : 50;
  const o = (100 - box) / 2;
  const gap = box * 0.12;
  const cell = (box - gap) / 2;
  const r = cell * 0.28;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="OmniKit">
      {!bare ? <Rect x={0} y={0} width={100} height={100} rx={23} fill={OMNI_BLUE} /> : null}
      <Rect x={o} y={o} width={cell} height={cell} rx={r} fill={color} />
      <Circle cx={o + cell + gap + cell / 2} cy={o + cell / 2} r={cell / 2} fill={color} />
      <Rect x={o} y={o + cell + gap} width={cell} height={cell} rx={r} fill={color} />
      <Rect x={o + cell + gap} y={o + cell + gap} width={cell} height={cell} rx={r} fill={color} />
    </Svg>
  );
}

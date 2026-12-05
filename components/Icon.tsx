import { MaterialIcons } from '@expo/vector-icons';
import { cssInterop } from 'nativewind';
import { ComponentProps, useMemo } from 'react';
import { Dimensions, StyleProp, ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { ALWAYS_FILLED, ICON_MAP, ICONSAX } from './icons/iconsaxData';

/** Icon names stay the Material names the app already uses; each draws its Iconsax-style match. */
type IconName = ComponentProps<typeof MaterialIcons>['name'];

/**
 * Icons sit slightly dimmed against text (a softer, more refined look than full ink).
 * Pass `dim={false}` where an icon must be at full strength.
 */
const ICON_OPACITY = 0.95;

type GlyphProps = {
  name: IconName;
  size: number;
  color?: string;
  filled?: boolean;
  dim?: boolean;
  style?: StyleProp<ViewStyle> & { color?: string };
};

function Glyph({ name, size, color = '#16212c', filled, dim = true, style }: GlyphProps) {
  const key = ICON_MAP[name];
  const glyph = key ? ICONSAX[key] : undefined;
  const useFilled = (filled || ALWAYS_FILLED.includes(name)) && !!glyph?.f;
  const xml = useMemo(
    () => (glyph ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${glyph.w} ${glyph.h}">${useFilled ? glyph.f : glyph.l}</svg>` : null),
    [glyph, useFilled],
  );
  const opacity = dim ? ICON_OPACITY : 1;

  if (!xml) {
    // Not mapped yet: keep the old glyph rather than show nothing.
    return <MaterialIcons name={name} size={size} color={color} style={[{ opacity }, style as object]} />;
  }
  // position: relative keeps it above absolutely positioned siblings on web (a bare <svg> is not positioned).
  return <SvgXml xml={xml} width={size} height={size} color={color} style={[{ opacity, position: 'relative' }, style as object]} />;
}

// Let NativeWind turn `text-*` classes into the icon's `color` prop.
// Without this, className colors are ignored and every icon renders in the default colour.
cssInterop(Glyph, {
  className: {
    target: 'style',
    nativeStyleToProp: { color: true },
  },
});

type IconProps = {
  name: IconName;
  size?: number;
  className?: string;
  /** Solid version, for selected / active states. */
  filled?: boolean;
  /** Slightly dimmed by default; false for full strength. */
  dim?: boolean;
  /** Explicit colour, for computed colours a class cannot express. Use className otherwise. */
  color?: string;
};

/**
 * Icons are drawn a little under their nominal size, and smaller on narrow screens (a 360 dp
 * wide phone gets about 85%), so rows and buttons keep their room on every phone.
 */
const ICON_SCALE = 0.94 * Math.min(1, Math.max(0.9, Dimensions.get('window').width / 400));

export function Icon({ name, size: nominal = 24, className, filled, dim, color }: IconProps) {
  const size = Math.round(nominal * ICON_SCALE);
  if (color && !className) return <Glyph name={name} size={size} color={color} filled={filled} dim={dim} />;
  // @ts-expect-error className is added by cssInterop above
  return <Glyph name={name} size={size} className={className} filled={filled} dim={dim} />;
}

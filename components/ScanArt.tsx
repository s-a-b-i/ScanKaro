/**
 * Vector artwork for the sky theme: the scanner logo, the Home scan-card picture and the
 * three welcome-screen scenes. Drawn with react-native-svg so it stays sharp at any size
 * and needs no image files. Colours are the theme's sky blues.
 */
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

const SKY = '#3AA0E4';
const DEEP = '#1468B0';
const LINE = '#C7DEF1';

/** Scanner corner brackets around a sky-blue page. */
export function ScanLogo({ size = 84 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="ScanKaro logo">
      <Defs>
        <LinearGradient id="lgBrk" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#4FB3EC" />
          <Stop offset="1" stopColor={DEEP} />
        </LinearGradient>
        <LinearGradient id="lgDoc" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#9AD6F8" />
          <Stop offset="1" stopColor={SKY} />
        </LinearGradient>
      </Defs>
      <G fill="none" stroke="url(#lgBrk)" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M8 30 V18 a10 10 0 0 1 10 -10 H30" />
        <Path d="M70 8 H82 a10 10 0 0 1 10 10 V30" />
        <Path d="M92 70 V82 a10 10 0 0 1 -10 10 H70" />
        <Path d="M30 92 H18 a10 10 0 0 1 -10 -10 V70" />
      </G>
      <Path d="M30 22 H58 L72 36 V74 a5 5 0 0 1 -5 5 H33 a5 5 0 0 1 -5 -5 V27 a5 5 0 0 1 5 -5 Z" fill="url(#lgDoc)" />
      <Path d="M58 22 V31 a5 5 0 0 0 5 5 H72 Z" fill="#D8F0FD" />
      <Rect x={37} y={45} width={26} height={4} rx={2} fill="#ffffff" />
      <Rect x={37} y={54} width={26} height={4} rx={2} fill="#ffffff" opacity={0.9} />
      <Rect x={37} y={63} width={17} height={4} rx={2} fill="#ffffff" opacity={0.8} />
    </Svg>
  );
}

/** A page with text lines; used inside the larger scenes. */
function Page({ x, y, w, h, rotate = 0, lines = 5, tint = '#ffffff' }: { x: number; y: number; w: number; h: number; rotate?: number; lines?: number; tint?: string }) {
  const pad = w * 0.14;
  return (
    <G transform={`translate(${x} ${y}) rotate(${rotate})`}>
      <Rect x={-w / 2 + 3} y={-h / 2 + 5} width={w} height={h} rx={7} fill="#1A5C8A" opacity={0.08} />
      <Rect x={-w / 2} y={-h / 2} width={w} height={h} rx={7} fill={tint} stroke="#DCEAF6" strokeWidth={1} />
      {Array.from({ length: lines }).map((_, i) => (
        <Rect
          key={i}
          x={-w / 2 + pad}
          y={-h / 2 + pad + i * (h - pad * 2) / lines}
          width={(w - pad * 2) * (i === lines - 1 ? 0.6 : i % 2 ? 0.85 : 1)}
          height={Math.max(3, h * 0.035)}
          rx={2}
          fill={LINE}
        />
      ))}
    </G>
  );
}

/** Soft white cloud wisps for satin blue surfaces (Azure Silk). Fills its parent. */
export function CloudWisps({ width, height }: { width: number; height: number }) {
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      <Defs>
        <RadialGradient id="cwA" cx="0.5" cy="0.5" r="0.5">
          <Stop offset="0" stopColor="#ffffff" stopOpacity={0.34} />
          <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id="cwB" cx="0.5" cy="0.5" r="0.5">
          <Stop offset="0" stopColor="#ffffff" stopOpacity={0.22} />
          <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={width * 0.86} cy={height * 0.12} rx={width * 0.42} ry={height * 0.32} fill="url(#cwA)" />
      <Ellipse cx={width * 0.18} cy={height * 1.02} rx={width * 0.4} ry={height * 0.3} fill="url(#cwB)" />
      <Ellipse cx={width * 0.02} cy={height * 0.05} rx={width * 0.3} ry={height * 0.26} fill="url(#cwB)" />
    </Svg>
  );
}

/** Home card picture: a page caught mid-scan, in corner brackets with a glowing scan line. */
export function DocScanArt({ width = 120, onBlue = false }: { width?: number; /** White lines for blue cards. */ onBlue?: boolean }) {
  const brk = onBlue ? '#ffffff' : 'url(#dsBrk)';
  const glow = onBlue ? '#ffffff' : '#7FD0FF';
  return (
    <Svg width={width} height={width * 0.86} viewBox="0 0 120 103">
      <Defs>
        <RadialGradient id="dsGlow" cx="0.5" cy="0.5" r="0.5">
          <Stop offset="0" stopColor={glow} stopOpacity={onBlue ? 0.3 : 0.55} />
          <Stop offset="1" stopColor={glow} stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id="dsBeam" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#7FD0FF" stopOpacity={0} />
          <Stop offset="0.5" stopColor="#ffffff" stopOpacity={1} />
          <Stop offset="1" stopColor="#7FD0FF" stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id="dsBrk" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#5CC0F0" />
          <Stop offset="1" stopColor={DEEP} />
        </LinearGradient>
      </Defs>
      <Ellipse cx={62} cy={52} rx={56} ry={46} fill="url(#dsGlow)" />
      <Page x={64} y={50} w={52} h={68} rotate={10} lines={6} />
      <G transform="translate(64 50) rotate(10)">
        <Path d="M-14 -34 H6 L18 -22 V-10" fill="none" stroke="#DCEAF6" strokeWidth={0} />
        <Rect x={-16} y={-20} width={14} height={14} rx={3} fill="#DDEEFA" />
        <Path d="M-12 -13 l3 3 l6 -7" stroke={SKY} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </G>
      <G fill="none" stroke={brk} strokeWidth={4} strokeLinecap="round" opacity={onBlue ? 0.95 : 1}>
        <Path d="M28 22 V14 a6 6 0 0 1 6 -6 H42" />
        <Path d="M86 8 H94 a6 6 0 0 1 6 6 V22" />
        <Path d="M100 78 V86 a6 6 0 0 1 -6 6 H86" />
        <Path d="M42 92 H34 a6 6 0 0 1 -6 -6 V78" />
      </G>
      <Ellipse cx={64} cy={56} rx={46} ry={6} fill={glow} opacity={onBlue ? 0.25 : 0.35} />
      <Rect x={18} y={54.5} width={92} height={3} rx={1.5} fill="url(#dsBeam)" />
      <Path d="M108 20 l2 -6 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 Z" fill={onBlue ? '#ffffff' : '#9AD6F8'} opacity={onBlue ? 0.85 : 1} />
    </Svg>
  );
}

export type SceneKind = 'scan' | 'convert' | 'private';

/** Soft clouds along the bottom of a scene. */
function Clouds() {
  return (
    <G>
      <Ellipse cx={60} cy={262} rx={110} ry={34} fill="url(#scCloud)" />
      <Ellipse cx={300} cy={258} rx={120} ry={38} fill="url(#scCloud)" />
      <Ellipse cx={180} cy={272} rx={170} ry={30} fill="url(#scCloud)" />
    </G>
  );
}

function Sparkle({ x, y, s = 1, o = 1 }: { x: number; y: number; s?: number; o?: number }) {
  return <Path d={`M${x} ${y - 7 * s} l${2 * s} ${5 * s} l${5 * s} ${2 * s} l${-5 * s} ${2 * s} l${-2 * s} ${5 * s} l${-2 * s} ${-5 * s} l${-5 * s} ${-2 * s} l${5 * s} ${-2 * s} Z`} fill="#8FD0F6" opacity={o} />;
}

function PhoneScene() {
  return (
    <G>
      <Page x={78} y={168} w={100} h={74} rotate={-16} lines={5} />
      <Page x={92} y={186} w={100} h={74} rotate={-8} lines={5} />
      <Page x={276} y={176} w={92} h={70} rotate={14} lines={5} />
      <Ellipse cx={186} cy={238} rx={70} ry={10} fill="#1A5C8A" opacity={0.12} />
      <G transform="translate(186 140) rotate(-9)">
        <Rect x={-56} y={-104} width={112} height={208} rx={20} fill="url(#scBody)" />
        <Rect x={-50} y={-98} width={100} height={196} rx={15} fill="url(#scScreen)" />
        <Rect x={-14} y={-92} width={28} height={6} rx={3} fill="#0F2A44" opacity={0.6} />
        <Rect x={-32} y={-62} width={64} height={86} rx={5} fill="#ffffff" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Rect key={i} x={-24} y={-52 + i * 14} width={i === 4 ? 30 : 48} height={4} rx={2} fill={LINE} />
        ))}
        <G fill="none" stroke={SKY} strokeWidth={4} strokeLinecap="round">
          <Path d="M-40 -60 V-72 H-28" />
          <Path d="M28 -72 H40 V-60" />
          <Path d="M40 24 V36 H28" />
          <Path d="M-28 36 H-40 V24" />
        </G>
        <Rect x={-50} y={-98} width={50} height={196} rx={15} fill="#ffffff" opacity={0.12} />
      </G>
      <Sparkle x={300} y={92} s={1.2} />
      <Sparkle x={70} y={104} s={0.9} o={0.8} />
    </G>
  );
}

function ConvertScene() {
  const chip = (x: number, y: number, label: string, r: number) => (
    <G transform={`translate(${x} ${y}) rotate(${r})`}>
      <Rect x={-33} y={-17} width={66} height={34} rx={11} fill="#1A5C8A" opacity={0.1} transform="translate(2 4)" />
      <Rect x={-33} y={-17} width={66} height={34} rx={11} fill="url(#scChip)" />
      <SvgText x={0} y={6} fontSize={15} fontWeight="700" fill="#ffffff" textAnchor="middle">
        {label}
      </SvgText>
    </G>
  );
  return (
    <G>
      <G fill="none" stroke="#9AD6F8" strokeWidth={2} strokeDasharray="4 6" strokeLinecap="round">
        <Path d="M150 110 C 120 80, 100 78, 82 84" />
        <Path d="M222 110 C 250 80, 268 80, 286 92" />
        <Path d="M222 176 C 254 196, 270 200, 288 196" />
      </G>
      <Page x={186} y={142} w={112} h={146} rotate={-5} lines={8} />
      {chip(74, 82, 'PDF', -8)}
      {chip(292, 92, 'DOCX', 8)}
      {chip(292, 198, 'XLSX', -6)}
      <G transform="translate(78 196) rotate(6)">
        <Rect x={-30} y={-24} width={60} height={48} rx={12} fill="#ffffff" stroke="#DCEAF6" />
        <SvgText x={0} y={7} fontSize={20} fontWeight="700" fill={SKY} textAnchor="middle">
          Aa
        </SvgText>
      </G>
      <Sparkle x={150} y={52} s={1.1} />
    </G>
  );
}

function PrivateScene() {
  return (
    <G>
      <Page x={104} y={150} w={96} h={124} rotate={-14} lines={7} />
      <Page x={266} y={156} w={96} h={124} rotate={12} lines={7} />
      <Ellipse cx={186} cy={238} rx={62} ry={10} fill="#1A5C8A" opacity={0.12} />
      <Path d="M186 40 L252 64 V128 C252 176 222 208 186 226 C150 208 120 176 120 128 V64 Z" fill="url(#scShield)" />
      <Path d="M186 40 L252 64 V128 C252 176 222 208 186 226 Z" fill="#ffffff" opacity={0.12} />
      <Path d="M168 118 V104 a18 18 0 0 1 36 0 V118" fill="none" stroke="#ffffff" strokeWidth={8} strokeLinecap="round" />
      <Rect x={156} y={116} width={60} height={50} rx={10} fill="#ffffff" />
      <Circle cx={186} cy={136} r={6} fill={DEEP} />
      <Rect x={183} y={138} width={6} height={14} rx={3} fill={DEEP} />
      <Sparkle x={282} y={62} s={1.2} />
      <Sparkle x={92} y={74} s={0.9} o={0.8} />
    </G>
  );
}

/** One welcome-screen picture (360 x 290 design space, scaled to `width`). */
export function OnboardScene({ kind, width }: { kind: SceneKind; width: number }) {
  return (
    <Svg width={width} height={(width * 290) / 360} viewBox="0 0 360 290">
      <Defs>
        <LinearGradient id="scCloud" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#D6EBFA" stopOpacity={0.9} />
          <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id="scBody" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#2E6A99" />
          <Stop offset="1" stopColor="#0F2A44" />
        </LinearGradient>
        <LinearGradient id="scScreen" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#EAF6FE" />
          <Stop offset="1" stopColor="#A9D6F5" />
        </LinearGradient>
        <LinearGradient id="scChip" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#4FB3EC" />
          <Stop offset="1" stopColor={DEEP} />
        </LinearGradient>
        <LinearGradient id="scShield" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#62C0F2" />
          <Stop offset="1" stopColor={DEEP} />
        </LinearGradient>
      </Defs>
      <Clouds />
      {kind === 'scan' ? <PhoneScene /> : kind === 'convert' ? <ConvertScene /> : <PrivateScene />}
    </Svg>
  );
}

import type { ToolProps } from '../types';
import Scanner from './Scanner';

export default function Slides({ tool }: ToolProps) {
  return <Scanner tool={tool} mode="slides" />;
}

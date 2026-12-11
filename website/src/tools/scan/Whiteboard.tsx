import type { ToolProps } from '../types';
import Scanner from './Scanner';

export default function Whiteboard({ tool }: ToolProps) {
  return <Scanner tool={tool} mode="whiteboard" />;
}

import type { ToolProps } from '../types';
import Scanner from './Scanner';

export default function Timestamp({ tool }: ToolProps) {
  return <Scanner tool={tool} mode="timestamp" />;
}

import type { ToolProps } from '../types';
import Scanner from './Scanner';

export default function ScanCard({ tool }: ToolProps) {
  return <Scanner tool={tool} mode="card" />;
}

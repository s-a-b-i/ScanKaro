import type { ToolProps } from '../types';
import Scanner from './Scanner';

export default function ScanToPdf({ tool }: ToolProps) {
  return <Scanner tool={tool} mode="general" />;
}

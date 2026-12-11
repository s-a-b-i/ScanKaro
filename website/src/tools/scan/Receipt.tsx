import type { ToolProps } from '../types';
import Scanner from './Scanner';

export default function Receipt({ tool }: ToolProps) {
  return <Scanner tool={tool} mode="receipt" />;
}

import type { ToolProps } from '../types';
import Scanner from './Scanner';

export default function IdCards({ tool }: ToolProps) {
  return <Scanner tool={tool} mode="idCards" />;
}

import type { ToolProps } from '../types';
import Scanner from './Scanner';

export default function Book({ tool }: ToolProps) {
  return <Scanner tool={tool} mode="book" />;
}

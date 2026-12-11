import type { ToolProps } from '../types';
import Translate from './Translate';

export default function TranslateDoc({ tool }: ToolProps) {
  return <Translate tool={tool} source="doc" />;
}

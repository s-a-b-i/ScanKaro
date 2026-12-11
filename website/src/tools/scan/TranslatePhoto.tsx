import type { ToolProps } from '../types';
import Translate from './Translate';

export default function TranslatePhoto({ tool }: ToolProps) {
  return <Translate tool={tool} source="photo" />;
}

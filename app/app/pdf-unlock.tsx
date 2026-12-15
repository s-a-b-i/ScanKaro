/**
 * Unlock PDF: removes the open password (or the print/copy restrictions) from a PDF the user
 * is allowed to change, on the phone (utils/pdfUnlock.ts).
 */
import { File } from 'expo-file-system';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { FileCard, Notice, PasswordField, PdfFirstPage } from '../components/tools/doc/DocParts';
import { ActionButton, Busy, guard, ResultActions, Section, ToolIntro, ToolShell } from '../components/tools/ToolKit';
import { pickPdfs } from '../utils/pdf';
import { readSecurity, SecurityInfo, unlockPdf, UnlockedFile } from '../utils/pdfUnlock';

type Picked = { uri: string; name: string; size: number; security: SecurityInfo | null; needsPassword: boolean };

export default function PdfUnlockScreen() {
  const [file, setFile] = useState<Picked | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [result, setResult] = useState<UnlockedFile | null>(null);

  const pick = () =>
    guard(async () => {
      const [picked] = await pickPdfs(false);
      if (!picked) return;
      setBusy({ message: 'Reading the PDF…' });
      try {
        const bytes = await new File(picked.uri).bytes();
        const sec = readSecurity(bytes);
        setResult(null);
        setPassword('');
        setFile({ ...picked, size: bytes.length, security: sec?.security ?? null, needsPassword: sec?.needsPassword ?? false });
      } finally {
        setBusy(null);
      }
    }, 'Could not open the PDF');

  const unlock = () =>
    guard(async () => {
      if (!file) return;
      setBusy({ message: 'Removing the password…' });
      try {
        setResult(await unlockPdf(file.uri, password, file.name));
      } finally {
        setBusy(null);
      }
    }, 'Could not unlock');

  const reset = () => {
    setFile(null);
    setResult(null);
    setPassword('');
  };

  const canUnlock = !!file?.security && (!file.needsPassword || password.length > 0);

  return (
    <ToolShell
      title="Unlock PDF"
      busy={busy}
      footer={file?.security && !result ? <ActionButton label="Unlock PDF" icon="lock-open" disabled={!canUnlock} onPress={() => void unlock()} /> : undefined}
    >
      {!file ? (
        <ToolIntro
          icon="lock-open"
          title="Remove a PDF password"
          text="Makes an unlocked copy of a password-protected PDF, so it opens without the password and can be printed, copied and edited."
        >
          <ActionButton label="Choose a PDF" icon="folder-open" onPress={() => void pick()} />
          <Notice text="Only for PDFs you own or are allowed to change. You need the PDF's password; nothing is guessed or uploaded." />
        </ToolIntro>
      ) : (
        <View>
          <FileCard
            name={file.name}
            size={file.size}
            icon="picture-as-pdf"
            detail={file.security ? `${file.security.method} protected` : 'No password'}
            onChange={() => void pick()}
          />
          {!file.security ? (
            <Notice text="This PDF has no password or restrictions. There is nothing to remove." icon="check" tone="good" />
          ) : result ? (
            <View>
              <Notice text={`Unlocked. The copy opens without a password and has no restrictions.`} icon="check" tone="good" />
              <PdfFirstPage uri={result.uri} />
              {result.pages ? (
                <Text className="mt-3 text-center font-inter text-[14px] text-on-surface-variant">
                  {result.pages} {result.pages === 1 ? 'page' : 'pages'}
                </Text>
              ) : null}
              <ResultActions files={[{ uri: result.uri, name: result.name, mimeType: 'application/pdf', size: result.size }]} origin="pdf-unlock" onDone={reset} />
            </View>
          ) : (
            <View>
              {file.needsPassword ? (
                <Section title="Password" hint="The password that opens the PDF, or its owner (permissions) password.">
                  <PasswordField value={password} onChange={setPassword} placeholder="PDF password" onSubmit={() => canUnlock && void unlock()} />
                </Section>
              ) : (
                <Notice text="This PDF opens without a password but limits printing, copying or editing. Unlocking removes those limits; no password is needed." />
              )}
              <Notice text="Only remove passwords from files you own or are allowed to change." icon="warning" tone="warn" />
            </View>
          )}
        </View>
      )}
    </ToolShell>
  );
}

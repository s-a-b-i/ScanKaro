// Shared by Translate photo and Translate doc: OCR, then translate, side by side.
import { useEffect, useState } from 'react';
import { EXT_BUILD } from '../../lib/build';
import type { Tool } from '../../data';
import { Busy, Button, Field, FileList, FilePicker, Note, Panel, Result, Segmented, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { CameraView, useCamera } from './camera';
import { extractPages, releaseOcr } from './ocr';
import { TARGET_LANGS, canTranslateOnDevice, translateText } from './translateApi';
import { LangSelect, StartAgain, TextBox, langIso, textBlob } from './common';
import { canvasToJpeg } from './core';
import './scan.css';

const RTL = ['ur', 'ar', 'fa'];

export default function Translate({ tool, source }: { tool: Tool; source: 'photo' | 'doc' }) {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [input, setInput] = useState<'camera' | 'upload'>('upload');
  const [langs, setLangs] = useState('eng');
  const [target, setTarget] = useState('ur');
  const [original, setOriginal] = useState<string | null>(null);
  const [translated, setTranslated] = useState('');
  const [online, setOnline] = useState<boolean | null>(null);
  const [onDevice, setOnDevice] = useState(false);
  const [saved, setSaved] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const initial = useInitialFiles();
  const from = langIso(langs);
  const cam = useCamera(source === 'photo' && input === 'camera' && !files.length && original == null);

  useEffect(() => {
    if (initial?.length) setFiles(initial);
  }, [initial]);
  useEffect(() => () => releaseOcr(), []);
  useEffect(() => {
    let alive = true;
    void canTranslateOnDevice(from, target).then((ok) => alive && setOnDevice(ok));
    return () => {
      alive = false;
    };
  }, [from, target]);

  const doTranslate = async (text: string) => {
    task.setLabel('Translating…');
    task.setProgress(0);
    const r = await translateText(text, from, target, (f) => task.setProgress(f));
    setTranslated(r.text);
    setOnline(r.online);
  };

  const run = () =>
    void task.run(async () => {
      const pages = await extractPages(files, {
        langs,
        onProgress: (label, f) => {
          task.setLabel(`Reading text · ${label}`);
          task.setProgress(f);
        },
      });
      const text = pages
        .map((p) => p.text)
        .join('\n\n')
        .trim();
      setOriginal(text);
      if (!text) throw new Error('No text was found. Try another text language or a sharper photo.');
      await doTranslate(text);
    }, 'Reading text…');

  const capture = () =>
    void task.run(async () => {
      const c = cam.grab();
      if (!c) return;
      setFiles([{ name: `Photo ${new Date().toLocaleTimeString().replace(/:/g, '.')}.jpg`, blob: await canvasToJpeg(c, 0.92) }]);
    });

  const reset = () => {
    setFiles([]);
    setOriginal(null);
    setTranslated('');
    setOnline(null);
    setSaved(null);
  };

  const targetLabel = TARGET_LANGS.find((l) => l.iso === target)?.label ?? target;
  const base = files[0] ? baseName(files[0].name) : 'Text';

  if (saved)
    return (
      <div className="sk-tool">
        <Result files={saved} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );

  const targetSelect = (
    <Field label="Translate to">
      <select value={target} onChange={(e) => setTarget(e.target.value)}>
        {TARGET_LANGS.map((l) => (
          <option key={l.iso} value={l.iso}>
            {l.label}
          </option>
        ))}
      </select>
    </Field>
  );

  if (original != null)
    return (
      <div className="sk-tool">
        <div className="sk-split">
          <Panel title="Original">
            <TextBox value={original} onChange={setOriginal} name={`${base} original.txt`} rows={14} dir={RTL.includes(from) ? 'rtl' : 'auto'} />
          </Panel>
          <Panel title={targetLabel}>
            <TextBox value={translated} onChange={setTranslated} name={`${base} ${targetLabel}.txt`} rows={14} dir={RTL.includes(target) ? 'rtl' : 'auto'} />
          </Panel>
        </div>
        {online ? <Note icon="cloud">This text was sent to an online translation service (MyMemory) to translate it.</Note> : null}
        {online === false ? <Note icon="lock">Translated in your browser. Nothing was sent anywhere.</Note> : null}
        <Panel>
          <div className="sk-row wrap" style={{ alignItems: 'flex-end' }}>
            {targetSelect}
            <Button kind="soft" icon="translate" disabled={task.busy || !original.trim()} onClick={() => void task.run(() => doTranslate(original), 'Translating…')}>
              Translate again
            </Button>
            <Button
              icon="save"
              disabled={!translated.trim() || task.busy}
              onClick={() =>
                setSaved([
                  { name: `${base} ${targetLabel}.txt`, blob: textBlob(translated) },
                  { name: `${base} original.txt`, blob: textBlob(original) },
                ])
              }
            >
              {EXT_BUILD ? 'Save' : 'Save to Files'}
            </Button>
          </div>
          {!onDevice ? <p className="muted sk-small">Translation uses an online service for this language pair.</p> : null}
        </Panel>
        <Busy task={task} />
        <StartAgain onClick={reset} />
      </div>
    );

  return (
    <div className="sk-tool">
      
      {files.length ? (
        <Panel>
          <FileList files={files} onChange={setFiles} reorder={source === 'doc'} />
          {source === 'doc' ? <FilePicker accept="image/*,application/pdf,.pdf" multiple compact label="Add more" onPick={(f) => setFiles((x) => [...x, ...f])} /> : null}
        </Panel>
      ) : source === 'photo' && input === 'camera' ? (
        cam.error ? (
          <>
            <Note icon="no_photography">{cam.error}</Note>
            <FilePicker accept="image/*" onPick={setFiles} label="Choose a photo" />
          </>
        ) : (
          <CameraView cam={cam} controls={<><span /><button className="sk-shutter" onClick={capture} disabled={!cam.ready} aria-label="Take photo" /><span /></>} />
        )
      ) : (
        <FilePicker
          accept={source === 'photo' ? 'image/*' : 'image/*,application/pdf,.pdf'}
          multiple={source === 'doc'}
          onPick={setFiles}
          label={source === 'photo' ? 'Choose a photo' : 'Choose a document'}
          hint={source === 'photo' ? 'A photo with text, like a sign or a menu' : 'Scanned pages or a PDF'}
        />
      )}
      <Panel>
        <div className="sk-grid2">
          <LangSelect value={langs} onChange={setLangs} />
          {targetSelect}
        </div>
        {!onDevice ? <Note icon="cloud">Your browser cannot translate this pair by itself, so the text will be sent to an online translation service.</Note> : null}
        <Button icon="translate" onClick={run} disabled={!files.length || task.busy}>
          Read and translate
        </Button>
      </Panel>
      <Busy task={task} />
    </div>
  );
}

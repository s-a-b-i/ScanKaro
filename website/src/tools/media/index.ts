import { lazy } from 'react';
import type { ToolMap } from '../types';

// key (Tool.key in src/data.ts) -> lazy component. Several keys share one screen and pick a mode from tool.key.
const Convert = lazy(() => import('./Convert'));
const VideoEdit = lazy(() => import('./VideoEdit'));
const JoinMedia = lazy(() => import('./JoinMedia'));
const Downloader = lazy(() => import('./Downloader'));

const tools: ToolMap = {
  // Music
  songPlayer: lazy(() => import('./SongPlayer')),
  findSongs: lazy(() => import('./FindMedia')),
  saveAsMp3: Convert,
  trimAudio: lazy(() => import('./TrimAudio')),
  joinAudio: JoinMedia,
  audioSpeed: Convert,
  audioDetails: lazy(() => import('./AudioDetails')),

  // Video
  watchVideos: lazy(() => import('./FindMedia')),
  videoPlayer: lazy(() => import('./VideoPlayer')),
  videoToAudio: Convert,
  compressVideo: Convert,
  trimVideo: VideoEdit,
  cutOutAPart: VideoEdit,
  joinVideos: JoinMedia,
  videoToGif: VideoEdit,
  rotateVideo: Convert,
  changeSpeed: Convert,
  changeResolution: Convert,
  videoThumbnail: lazy(() => import('./VideoThumbnail')),

  // Download
  videoDownloader: Downloader,
  pickTheQuality: Downloader,
  audioOnly: Downloader,
  shareToDownload: Downloader,
  downloadsList: lazy(() => import('./DownloadsList')),
};

export default tools;

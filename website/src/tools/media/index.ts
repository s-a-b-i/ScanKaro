import { lazy } from 'react';
import type { ToolMap } from '../types';
import { EXT_BUILD } from '../../lib/build';

// key (Tool.key in src/data.ts) -> lazy component. Several keys share one screen and pick a mode from tool.key.
const Convert = lazy(() => import('./Convert'));
const VideoEdit = lazy(() => import('./VideoEdit'));
const JoinMedia = lazy(() => import('./JoinMedia'));

const tools: ToolMap = {
  // Music
  saveAsMp3: Convert,
  trimAudio: lazy(() => import('./TrimAudio')),
  joinAudio: JoinMedia,
  audioSpeed: Convert,
  audioDetails: lazy(() => import('./AudioDetails')),

  // Video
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
};

// Website only: players and downloaders. The extension build leaves them out completely.
if (!EXT_BUILD) {
  const Downloader = lazy(() => import('./Downloader'));
  Object.assign(tools, {
    songPlayer: lazy(() => import('./SongPlayer')),
    findSongs: lazy(() => import('./FindMedia')),
    watchVideos: lazy(() => import('./FindMedia')),
    videoPlayer: lazy(() => import('./VideoPlayer')),
    videoDownloader: Downloader,
    profileDownloader: lazy(() => import('./ProfileDownloader')),
    pickTheQuality: Downloader,
    audioOnly: Downloader,
    shareToDownload: Downloader,
    downloadsList: lazy(() => import('./DownloadsList')),
  });
}

export default tools;

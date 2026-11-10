import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import VideoPlayer, { useScreenFocused } from './VideoPlayer';
import { C } from '../constants/colors';

// ─── The tutorial lesson player ─────────────────────────────────────────────
// WEB keeps the plain <video> (VideoPlayer) — mobile Chrome / Samsung Internet
// already turn a wide clip sideways when it goes fullscreen.
//
// NATIVE uses expo-video (ExoPlayer), NOT the WebView player (2026-10-16). The
// WebView version failed tutorials two ways on the APK:
//   • Its fullscreen fought the app's portrait lock: turn the phone and the
//     screen flipped portrait ↔ landscape over and over, and it lagged.
//   • A phone-filmed clip carries a rotation flag the WebView's decoder applies
//     only some of the time, so the picture itself showed up sideways.
// ExoPlayer applies the rotation flag properly, and `fullscreenOptions` pins
// fullscreen to ONE orientation — landscape for a WIDE lesson, portrait for a
// VERTICAL one — so there is nothing left to flip.
// Turning the phone does NOT leave fullscreen (autoExitOnRotate off,
// 2026-10-16): it used to drop out mid-lesson and stop the clip. Only the
// back / exit button leaves, and the clip keeps playing if it was.
//
// THE CLIP'S REAL SHAPE WINS (2026-10-16). A lesson tagged WIDE that is
// really a vertical file was shown shrunk in a sideways fullscreen. `onShape`
// reports 'portrait' | 'landscape' ONCE per clip, from the decoded frame size,
// and the caller sizes the stage + fullscreen orientation from it. Once only:
// a shape that could change twice is the old flicker loop.
//
// SOUND ON — tutorials are the one exception to "every clip is silent" (user's
// call, 2026-10-16): lessons are narrated. Playing one takes audio focus like
// any video app. Still never autoplays, and pauses on blur / backgrounding.
export default function TutorialVideo({ url, width, height, wide, onShape }) {
  const reported = useRef(false);
  const report = (w, h) => {
    if (reported.current || !w || !h) return;
    reported.current = true;
    onShape?.(h > w ? 'portrait' : 'landscape');
  };
  if (Platform.OS === 'web') {
    return (
      <VideoPlayer
        url={url} width={width} height={height} preload="auto" radius={14} sound
        onRatio={r => report(r, 1)}
      />
    );
  }
  return <NativeTutorialVideo url={url} width={width} height={height} wide={wide} report={report} />;
}

function NativeTutorialVideo({ url, width, height, wide, report }) {
  const focused = useScreenFocused();
  const player = useVideoPlayer(url, (p) => {
    p.loop = false;
    p.muted = false;
  });

  // Frame size of the playing track. Cloudinary bakes any rotation flag into
  // the pixels, so width/height here are what the viewer actually sees.
  useEffect(() => {
    const fromTrack = t => report(t?.size?.width, t?.size?.height);
    fromTrack(player.videoTrack);
    const a = player.addListener('videoTrackChange', ({ videoTrack }) => fromTrack(videoTrack));
    const b = player.addListener('sourceLoad', ({ availableVideoTracks }) => fromTrack(availableVideoTracks?.[0]));
    return () => { a.remove(); b.remove(); };
  }, [player]);

  // Was the clip playing just now? Leaving fullscreen can pause it on the way
  // out; this lets the exit handler pick it back up.
  const wasPlaying = useRef(false);
  useEffect(() => {
    const sub = player.addListener('playingChange', ({ isPlaying }) => {
      if (isPlaying) wasPlaying.current = true;
      else setTimeout(() => { if (!player.playing) wasPlaying.current = false; }, 800);
    });
    return () => sub.remove();
  }, [player]);
  const resumeAfterFullscreen = () => {
    if (!wasPlaying.current) return;
    setTimeout(() => { try { if (!player.playing) player.play(); } catch {} }, 150);
  };

  useEffect(() => {
    if (!focused) { try { player.pause(); } catch {} }
  }, [focused, player]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s !== 'active') { try { player.pause(); } catch {} }
    });
    return () => sub.remove();
  }, [player]);

  return (
    <VideoView
      player={player}
      style={{ width, height, backgroundColor: C.lockedBg }}
      contentFit="contain"
      nativeControls
      allowsPictureInPicture={false}
      fullscreenOptions={{
        enable: true,
        orientation: wide ? 'landscape' : 'portrait',
        autoExitOnRotate: false,
      }}
      // A TextureView respects the ScaledRoot transform and the stage's rounded
      // clip; the default SurfaceView ignores both.
      surfaceType="textureView"
      onFullscreenExit={resumeAfterFullscreen}
    />
  );
}

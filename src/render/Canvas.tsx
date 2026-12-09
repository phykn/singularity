import Phaser from 'phaser';
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { Session } from '../session/Session.ts';
import { Scene } from './Scene.ts';
import { pixelFrame } from './timeline.ts';

// Fills the whole play layout behind the HUD and the footer. Reports ready once the scene has
// drawn a frame, and not while WebGL is lost.
export function Canvas({
  session,
  arena,
  onReady,
}: {
  session: Session;
  arena: RefObject<HTMLElement | null>;
  onReady: (ready: boolean) => void;
}) {
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const parent = node.current!,
      scene = new Scene(session);
    // The canvas holds one pixel per art pixel and is shown `unit` CSS pixels per pixel,
    // a whole number of device pixels; the scene learns where the arena sits in it.
    const measure = () => {
      const box = parent.getBoundingClientRect(),
        room = arena.current?.getBoundingClientRect() ?? box,
        frame = pixelFrame(
          parent.clientWidth || 360,
          parent.clientHeight || 320,
          room.width || 360,
          room.height || 320,
          window.devicePixelRatio || 1,
        );
      scene.setFrame(frame.unit, {
        left: room.left - box.left,
        top: room.top - box.top,
        width: room.width,
        height: room.height,
      });
      return frame;
    };
    const first = measure();
    onReady(false);
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent,
      width: first.width,
      height: first.height,
      // The nebula's fade ends in this color, so its border never shows on a wide screen.
      backgroundColor: '#00010b',
      scene: [scene],
      banner: false,
      audio: { noAudio: true },
      render: { antialias: false, pixelArt: true, roundPixels: true },
      scale: { mode: Phaser.Scale.NONE },
      fps: { target: 60 },
    });
    let disposed = false;
    const wait = () => {
      if (!disposed) game.events.once(Phaser.Core.Events.POST_RENDER, drawn);
    };
    const drawn = () => {
      if (disposed) return;
      if (!scene.sys.isActive()) return wait();
      const renderer = game.renderer;
      if (
        !(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer) ||
        !renderer.gl.isContextLost()
      )
        onReady(true);
    };
    wait();
    game.renderer.on(Phaser.Renderer.Events.LOSE_WEBGL, () => !disposed && onReady(false));
    game.renderer.on(Phaser.Renderer.Events.RESTORE_WEBGL, wait);
    const fit = () => {
      const frame = measure();
      if (game.scale.width !== frame.width || game.scale.height !== frame.height)
        game.scale.resize(frame.width, frame.height);
      Object.assign(game.canvas.style, {
        width: `${frame.width * frame.unit}px`,
        height: `${frame.height * frame.unit}px`,
      });
    };
    game.events.once(Phaser.Core.Events.READY, fit);
    const observer = new ResizeObserver(fit);
    observer.observe(parent);
    if (arena.current) observer.observe(arena.current);
    return () => {
      disposed = true;
      onReady(false);
      observer.disconnect();
      game.destroy(true);
    };
  }, [session, arena, onReady]);
  return <div className="canvas" ref={node} />;
}

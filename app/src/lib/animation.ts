import { MotionGlobalConfig as framer } from 'framer-motion';
import { MotionGlobalConfig as motion } from 'motion/react';
import { StorageState } from '../store/standard/StorageState';

export const animationSpeed = new StorageState<'normal' | 'fast' | 'off'>({
  key: 'animationSpeed',
  default: 'normal',
});

function applySpeed() {
  const speed = animationSpeed.value;
  if (typeof document !== 'undefined') document.documentElement.dataset.motion = speed;
  // HeroUI and Blinko can load separate copies of Motion.
  framer.skipAnimations = motion.skipAnimations = speed === 'off';
}

applySpeed();

export function setAnimationSpeed(speed: string) {
  if (speed !== 'normal' && speed !== 'fast' && speed !== 'off') return;
  animationSpeed.save(speed);
  applySpeed();
}

export function dialogTransition(duration: number) {
  return animationSpeed.value === 'normal'
    ? { type: 'spring' as const, bounce: 0.5, duration }
    : { type: 'tween' as const, duration: animationSpeed.value === 'off' ? 0 : 0.09 };
}

export function chartMotion() {
  if (animationSpeed.value === 'off') return { animation: false };
  if (animationSpeed.value === 'fast') return { animationDuration: 90, animationDurationUpdate: 90 };
  return {};
}

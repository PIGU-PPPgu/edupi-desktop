import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, Platform, type KeyboardEvent, type View } from 'react-native';

export type MeasurableViewRef = ComponentRef<typeof View>;

/**
 * Measures the exact overlap (in pt) between the bottom of `containerRef` in window
 * coordinates and the top of the software keyboard (`endCoordinates.screenY`).
 *
 * Inside iOS `pageSheet` modals (`presentation: 'modal'` or `<Modal presentationStyle="pageSheet">`),
 * React Native's `KeyboardAvoidingView` reads the modal root's relative `y = 0` instead of its real
 * screen offset (~60pt below the top), causing the Chinese Pinyin candidate bar to cover the bottom
 * composer. Comparing `measureInWindow` (`y + height`) directly against `endCoordinates.screenY`
 * computes the exact pixel overlap across every iPhone, iPad, and keyboard height with zero magic offsets.
 */
export function useKeyboardOverlap(containerRef: RefObject<MeasurableViewRef | null>): number {
  const [overlap, setOverlap] = useState(0);

  useEffect(() => {
    let active = true;

    const handleFrame = (evt: KeyboardEvent) => {
      const kbTop = evt.endCoordinates?.screenY;
      const kbHeight = evt.endCoordinates?.height ?? 0;
      if (typeof kbTop !== 'number' || kbHeight <= 0) {
        if (active) setOverlap(0);
        return;
      }
      const node = containerRef.current;
      if (node && typeof node.measureInWindow === 'function') {
        node.measureInWindow((_x: number, y: number, _w: number, h: number) => {
          if (!active) return;
          if (h > 0) {
            const rawOverlap = Math.max(0, Math.round(y + h - kbTop));
            setOverlap(Math.min(Math.round(kbHeight), rawOverlap));
          } else {
            setOverlap(Math.round(kbHeight));
          }
        });
      } else if (active) {
        setOverlap(Math.round(kbHeight));
      }
    };

    const handleHide = () => {
      if (active) setOverlap(0);
    };

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subShow = Keyboard.addListener(showEvent, handleFrame);
    const subHide = Keyboard.addListener(hideEvent, handleHide);
    const subChange =
      Platform.OS === 'ios' ? Keyboard.addListener('keyboardWillChangeFrame', handleFrame) : null;

    return () => {
      active = false;
      subShow.remove();
      subHide.remove();
      subChange?.remove();
    };
  }, [containerRef]);

  return overlap;
}

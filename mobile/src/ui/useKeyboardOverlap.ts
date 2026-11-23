import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { Dimensions, Keyboard, Platform, type KeyboardEvent, type View } from 'react-native';

export type MeasurableViewRef = ComponentRef<typeof View>;

/**
 * Computes the exact bottom padding (in pt) required to keep a bottom-anchored composer
 * completely above the iOS/Android software keyboard (including the Chinese Pinyin candidate bar).
 *
 * Root cause we solve:
 * Inside an iOS `UIModalPresentationPageSheet` (`presentation: 'modal'` or `<Modal presentationStyle="pageSheet">`),
 * React Native Fabric's `measureInWindow` reports coordinates relative to the modal's `UIViewController`
 * (`y = 0`, `h = screenHeight - ~62pt`), while `KeyboardEvent.endCoordinates.screenY` is in full
 * `UIScreen` coordinates. Subtracting `y + h - screenY` therefore under-pads by ~62pt — the exact
 * height of the iOS Chinese Pinyin candidate bar! On iPhone, every `pageSheet` modal is anchored flush
 * to the bottom of `Dimensions.get('screen').height`, so `screenHeight - screenY` is pixel-exact.
 */
export function useKeyboardOverlap(containerRef: RefObject<MeasurableViewRef | null>): number {
  const [overlap, setOverlap] = useState(0);

  useEffect(() => {
    let active = true;

    const handleFrame = (evt: KeyboardEvent) => {
      const kbTop = evt.endCoordinates?.screenY;
      const kbHeight = evt.endCoordinates?.height ?? 0;
      const screenHeight = Dimensions.get('screen').height;
      if (typeof kbTop !== 'number' || kbHeight <= 0) {
        if (active) setOverlap(0);
        return;
      }

      const fromBottom = Math.max(0, Math.round(screenHeight - kbTop));
      const trueKbHeight = fromBottom > 0 ? Math.max(fromBottom, Math.round(kbHeight)) : 0;

      if (Platform.OS === 'ios' && !Platform.isPad) {
        if (active) setOverlap(trueKbHeight);
        return;
      }

      const node = containerRef.current;
      if (node && typeof node.measureInWindow === 'function') {
        node.measureInWindow((_x: number, y: number, _w: number, h: number) => {
          if (!active) return;
          if (h > 0) {
            const rawOverlap = Math.max(0, Math.round(y + h - kbTop));
            setOverlap(Math.min(trueKbHeight, rawOverlap));
          } else {
            setOverlap(trueKbHeight);
          }
        });
      } else if (active) {
        setOverlap(trueKbHeight);
      }
    };

    const handleHide = () => {
      if (active) setOverlap(0);
    };

    const subs =
      Platform.OS === 'ios'
        ? [
            Keyboard.addListener('keyboardWillShow', handleFrame),
            Keyboard.addListener('keyboardDidShow', handleFrame),
            Keyboard.addListener('keyboardWillChangeFrame', handleFrame),
            Keyboard.addListener('keyboardDidChangeFrame', handleFrame),
            Keyboard.addListener('keyboardWillHide', handleHide),
            Keyboard.addListener('keyboardDidHide', handleHide),
          ]
        : [
            Keyboard.addListener('keyboardDidShow', handleFrame),
            Keyboard.addListener('keyboardDidHide', handleHide),
          ];

    return () => {
      active = false;
      for (const s of subs) s.remove();
    };
  }, [containerRef]);

  return overlap;
}

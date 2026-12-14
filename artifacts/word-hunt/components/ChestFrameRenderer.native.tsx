import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Image, type ImageRef } from 'expo-image';

/** A single exact-size image avoids platform-dependent clipping of moving atlases. */
export function ChestFrameRenderer({ source, frame, onLoad, onDisplay, onError }: {
  source: ImageRef; frame: number;
  onLoad: (frame: number) => void; onDisplay: (frame: number) => void; onError: () => void;
}) {
  return (
    <View style={styles.viewport} pointerEvents="none" testID="chest-video-frames" accessibilityLabel={`Chest frame ${frame}`}>
      <Image source={source} style={styles.fill} contentFit="contain" transition={0}
        onLoad={() => onLoad(frame)}
        onDisplay={() => onDisplay(frame)}
        onError={onError} />
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { width: '100%', height: '100%', overflow: 'hidden' },
  fill: { width: '100%', height: '100%' },
});
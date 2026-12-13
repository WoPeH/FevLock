// The password generator (US-10): a bottom sheet on the phone.
import { byTestId } from '../selectors.ts';

export const generator = {
  root: () => byTestId('generator'),
  preview: () => byTestId('generator-preview'),
  length: () => byTestId('generator-length'),
  lengthValue: () => byTestId('generator-length-value'),
  upper: () => byTestId('generator-upper'),
  lower: () => byTestId('generator-lower'),
  digits: () => byTestId('generator-digits'),
  symbols: () => byTestId('generator-symbols'),
  regenerate: () => byTestId('generator-regenerate'),
  use: () => byTestId('generator-use'),
};

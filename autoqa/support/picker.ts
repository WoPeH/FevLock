// The system file picker (DocumentsUI), driven in the native context (plan, spike SP2).
import { inNative } from './contexts.ts';

/** In an open "open file" picker, selects a file from Downloads. */
export async function pickFromDownloads(fileName: string): Promise<void> {
  await inNative(async () => {
    const file = $(`//*[@text="${fileName}"]`);
    // The picker starts in Recent, which is empty on API 28: go to Downloads through the roots.
    if (!(await file.waitForDisplayed({ timeout: 6000 }).then(() => true, () => false))) {
      await $('~Show roots').click();
      await $('//*[@text="Downloads"]').click();
      await file.waitForDisplayed({ timeout: 10_000 });
    }
    await file.click();
  });
}

/** In an open "create file" picker, saves under `fileName` in the folder it shows. */
export async function saveAs(fileName: string): Promise<void> {
  await inNative(async () => {
    const name = $('//android.widget.EditText');
    await name.waitForDisplayed({ timeout: 10_000 });
    await name.clearValue();
    await name.setValue(fileName);
    // SAVE is a Button on API 37 and a TextView on API 28; both have this id.
    await $('//*[@resource-id="android:id/button1"]').click();
  });
}

/** Leaves the picker without choosing a file. */
export async function cancelPicker(): Promise<void> {
  await inNative(() => driver.back());
}

// The system file picker (DocumentsUI), driven in the native context (plan, spike SP2).
import { inNative } from './contexts.ts';

/** Waits until the picker is the app in front (DocumentsUI, `com.google.android.documentsui`
 *  on API 37 and `com.android.documentsui` on API 28). */
async function pickerInFront(): Promise<void> {
  await driver.waitUntil(async () => (await driver.getCurrentPackage()).endsWith('.documentsui'), {
    timeout: 10_000,
    timeoutMsg: 'The system file picker did not open',
  });
}

/** Opens Downloads from the roots list. The path at the top and the folder title can say
 *  "Downloads" too, so the roots item is chosen by its id. */
async function openDownloadsRoot(): Promise<void> {
  await $('~Show roots').click();
  await $('//*[@resource-id="android:id/title" and @text="Downloads"]').click();
}

/** In an open "open file" picker, selects a file from Downloads. */
export async function pickFromDownloads(fileName: string): Promise<void> {
  await inNative(async () => {
    const file = $(`//*[@text="${fileName}"]`);
    // The picker starts in Recent, which is empty on API 28, or in the folder it used last,
    // whose list can be out of date: then go to Downloads through the roots.
    if (!(await file.waitForDisplayed({ timeout: 6000 }).then(() => true, () => false))) {
      await openDownloadsRoot();
      await file.waitForDisplayed({ timeout: 10_000 });
    }
    await file.click();
  });
}

/** The file name an open "create file" picker suggests. */
export async function createFileName(): Promise<string> {
  return inNative(async () => {
    await pickerInFront();
    const name = $('//android.widget.EditText');
    await name.waitForDisplayed({ timeout: 10_000 });
    return name.getText();
  });
}

/** In an open "create file" picker, goes to Downloads and saves there under `fileName`. */
export async function saveToDownloads(fileName: string): Promise<void> {
  await inNative(async () => {
    const name = $('//android.widget.EditText');
    await name.waitForDisplayed({ timeout: 10_000 });
    // The picker opens in the folder it used last.
    await openDownloadsRoot();
    await name.waitForDisplayed();
    await name.clearValue();
    await name.setValue(fileName);
    // SAVE is a Button on API 37 and a TextView on API 28; both have this id.
    await $('//*[@resource-id="android:id/button1"]').click();
  });
}

/** Leaves the picker without choosing a file, once it is in front. */
export async function cancelPicker(): Promise<void> {
  await inNative(async () => {
    await pickerInFront();
    await driver.back();
  });
}

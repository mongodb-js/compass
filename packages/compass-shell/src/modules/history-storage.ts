import {
  UserData,
  ipcUserDataBackend,
  z,
  type UserDataBackend,
} from '@mongodb-js/compass-user-data';

export class HistoryStorage {
  fileName = 'shell-history';
  userData;

  constructor(backend: UserDataBackend = ipcUserDataBackend) {
    this.userData = new UserData(z.string().array(), 'ShellHistory', backend);
  }

  /**
   * Saves the history to disk, it creates the directory and the file if
   * not existing and replaces the file content.
   *
   * @param {string[]} history - An array of history entries sorted from
   * newest to oldest.
   */
  async save(history: string[]) {
    await this.userData.write(this.fileName, history);
  }

  /**
   * Loads the history from disk. Returns an empty array if the file does
   * not exist or cannot be accessed.
   *
   * @returns {Promise<string[]>} An array of history entries sorted from
   * newest to oldest.
   */
  async load(): Promise<string[]> {
    return (await this.userData.readOne(this.fileName)) ?? [];
  }
}

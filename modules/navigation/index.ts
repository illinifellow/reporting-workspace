/**
 * Full-page navigation, the one place sagas and screens leave the page (sign-in, sign-out).
 */

/**
 * Loads another page of the application.
 *
 * @param path - Same-origin path.
 */
export const navigateTo = (path: string): void => {
  window.location.assign(path);
};

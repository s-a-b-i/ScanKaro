// Stand-in for @imgly/background-removal in the extension build. That library downloads its engine and models from a
// web address at run time (remotely hosted code, which Chrome does not allow in an extension) and ships a pre-minified
// runtime, so the extension leaves background removal out. The two tools that need it are not listed there either.
export async function removeBackground(): Promise<Blob> {
  throw new Error('Background removal is available on the DoItAll website.');
}
export default { removeBackground };

// Just enough of jszip's types for the unit-test build.
declare class JSZip {
  [k: string]: any
  static loadAsync(data: any): Promise<JSZip>
}
export default JSZip

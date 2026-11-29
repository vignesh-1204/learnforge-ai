declare module "sql.js" {
  export type SqlValue = number | string | Uint8Array | null;
  export interface SqlJsDatabase {
    run(sql: string, params?: unknown[]): void;
    export(): Uint8Array;
    close(): void;
  }
  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number>) => SqlJsDatabase;
  }
  export default function initSqlJs(config?: {
    locateFile?: (file: string) => string;
  }): Promise<SqlJsStatic>;
}

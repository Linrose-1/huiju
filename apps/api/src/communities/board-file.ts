import ExcelJS from 'exceljs'
import { fail } from '../flow/common.js'

export async function workbook(columns:string[],rows:string[][]) {
  if(rows.some(row=>row.some(cell=>cell.length>32767))) return fail('BOARD_CELL_SIZE','存在超长内容，请调整导出列')
  const book=new ExcelJS.Workbook()
  const sheet=book.addWorksheet('数据明细',{views:[{state:'frozen',ySplit:1}]})
  sheet.columns=columns.map(header=>({header,width:24}))
  sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}}
  sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF16634F'}}
  // Strings only. User-written names and answers are never interpreted as formulas.
  for(const row of rows) sheet.addRow(row)
  return Buffer.from(await book.xlsx.writeBuffer()).toString('base64')
}

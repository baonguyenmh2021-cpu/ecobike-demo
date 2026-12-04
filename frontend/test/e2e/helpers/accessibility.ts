import AxeBuilder from '@axe-core/playwright';
import {expect,test,type Page} from '@playwright/test';
import {writeFile} from 'node:fs/promises';

export async function auditAccessibility(page:Page,width:number){
  const report=await new AxeBuilder({page})
    .withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'])
    .analyze();
  const body=JSON.stringify({url:page.url(),width,violations:report.violations,incomplete:report.incomplete});
  await writeFile(test.info().outputPath(`accessibility-${width}-${Date.now()}.json`),body);
  await test.info().attach(`accessibility-${width}`,{
    body,
    contentType:'application/json',
  });
  // Aggregate every viewport/state; every violation still fails the overall test.
  expect.soft(report.violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target)}))).toEqual([]);
}

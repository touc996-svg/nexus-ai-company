export const departments = [
 ['executive','Executive','executive_assistant','mission','Review strategic priorities and evidence'],
 ['marketing','Marketing','marketing_assistant','marketing','Review campaign performance and drafts'],
 ['sales','Sales','sales_assistant','crm','Review pipeline and lead qualification'],
 ['support','Customer Support','customer_service','customer','Review customer requests and escalations'],
 ['finance','Finance','financial_operations','cost','Review authorized financial records and cost evidence'],
 ['hr','Human Resources','hr_assistant','workforce','Review onboarding and approved policies'],
 ['operations','Operations','operations_assistant','workflows','Review workflow exceptions'],
 ['data','Data & Analytics','data_analyst','reports','Review evidence and reporting gaps'],
 ['cyber','Cybersecurity','cybersecurity_assistant','security','Review reported security events'],
 ['it','IT & DevOps','it_support','security','Review approved diagnostic evidence'],
 ['research','Research','research_analyst','war','Review cited research sources'],
 ['legal','Legal & Compliance','legal_research','reports','Review supplied policies and flag gaps'],
] as const
export const enterpriseConnectors = ['Salesforce','HubSpot','Slack','Microsoft Teams','Google Calendar','Microsoft Outlook','Stripe','GitHub','Jira'] as const
export function departmentObjective(id:string, detail:string){
 const department=departments.find(d=>d[0]===id)
 if(!department||!detail.trim()||detail.trim().length>300)throw Error('invalid_department_objective')
 return `${department[1]} review: ${detail.trim()}. Use authorized evidence only; draft recommendations for manager review. No external actions.`
}

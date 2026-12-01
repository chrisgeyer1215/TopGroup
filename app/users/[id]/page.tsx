import MemberProfile from '../../profile/member-profile';
export default async function UserPage({params}:{params:Promise<{id:string}>}){return <MemberProfile target={(await params).id}/>}

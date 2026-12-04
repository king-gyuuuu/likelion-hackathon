// 접근 차단 안내 (FEAT-011)
// 다른 사람의 결과이거나, 세션이 없거나, 이미 삭제된 결과를 열면 이 화면으로 온다.
// 결과가 "없는지"와 "권한이 없는지"를 구분하지 않고 같은 안내를 보여준다.
import { Link } from 'react-router-dom';
import { ArrowRightIcon, LockIcon } from '../components/Icons';

export default function AccessDeniedPage() {
  return (
    <div className="page">
      <section className="card empty-hero">
        <span className="empty-icon"><LockIcon size={26} /></span>
        <h2>이 파일이나 결과는 지금 확인할 수 없어요</h2>
        <p>로그인 없이 쓰는 서비스라, 지금 브라우저에서 올린 파일의 결과만 볼 수 있어요.<br />
          요청한 결과가 없거나, 이미 삭제됐거나(업로드 24시간 후 자동 삭제), 다른 사람의 결과일 수 있어요.</p>
        <Link to="/upload" className="btn btn-primary btn-lg">새 파일 검사하기 <ArrowRightIcon /></Link>
      </section>
    </div>
  );
}

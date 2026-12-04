// 접근 차단 안내 화면 (FEAT-011 / 와이어프레임 08)
// 다른 사람의 결과이거나, 세션이 없거나, 이미 삭제된 결과를 열면 이 화면으로 온다.
// 결과가 "없는지"와 "권한이 없는지"를 구분하지 않고 같은 안내를 보여준다.
import { Link } from 'react-router-dom';

export default function AccessDeniedPage() {
  return (
    <div className="page page-center">
      <h1 className="page-title-sm">접근 차단 안내</h1>
      <div className="card denied">
        <span className="denied-icon" aria-hidden="true">접</span>
        <strong className="denied-title">이 파일이나 결과는 현재 검사 흐름에서 확인할 수 없습니다.</strong>
        <p className="muted">현재 흐름에서 제출한 파일의 결과만 조회할 수 있습니다.</p>
        <p className="muted">요청한 결과가 없거나 자료가 이미 제거되었을 수 있습니다.</p>
        <Link to="/upload" className="btn btn-primary btn-block">새 파일 검사하기</Link>
      </div>
    </div>
  );
}

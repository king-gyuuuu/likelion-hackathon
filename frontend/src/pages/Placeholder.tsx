// front1 담당 화면(업로드·검사 진행) 자리표시. front1 브랜치와 합칠 때 실제 화면으로 교체된다.
export default function Placeholder({ title }: { title: string }) {
  return (
    <div className="page">
      <h1 className="page-title">{title}</h1>
      <div className="card notice">
        <p>이 화면은 front1 브랜치에서 구현합니다.</p>
      </div>
    </div>
  );
}

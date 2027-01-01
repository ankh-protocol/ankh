// A page far down the contents is in view from the start.
{
  const list = document.querySelector('.sidebar');
  const link = list.querySelector('[aria-current="page"]');
  if (link && link.offsetTop + link.offsetHeight > list.clientHeight - 24) list.scrollTop = link.offsetTop - list.clientHeight / 2;
}

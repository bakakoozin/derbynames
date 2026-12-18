CREATE TABLE lineup_results (
  userId int NOT NULL,
  id varchar(36) NOT NULL,
  finishedAt timestamp NOT NULL,
  rotations int NOT NULL,
  penalties int NOT NULL,
  PRIMARY KEY (userId, id)
);

package datamodels

import (
	"context"
	"errors"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

// MongoStore keeps each note as one document, with its tags and comments inside it, and copies
// each author's name into the notes and comments that show it.
type MongoStore struct {
	db *mongo.Database
}

func NewMongoStore(db *mongo.Database) *MongoStore { return &MongoStore{db: db} }

type authorDoc struct {
	ID   string `bson:"_id"`
	Name string `bson:"name"`
}

type noteDoc struct {
	ID         string       `bson:"_id"`
	AuthorID   string       `bson:"authorId"`
	AuthorName string       `bson:"authorName"`
	Title      string       `bson:"title"`
	Body       string       `bson:"body"`
	Tags       []string     `bson:"tags"`
	Created    time.Time    `bson:"created"`
	Comments   []commentDoc `bson:"comments"`
}

type commentDoc struct {
	ID         string    `bson:"_id"`
	AuthorID   string    `bson:"authorId"`
	AuthorName string    `bson:"authorName"`
	Text       string    `bson:"text"`
	Created    time.Time `bson:"created"`
}

func (s *MongoStore) Setup(ctx context.Context) error {
	_, err := s.db.Collection("notes").Indexes().CreateMany(ctx, []mongo.IndexModel{
		{Keys: bson.D{{Key: "tags", Value: 1}, {Key: "created", Value: -1}, {Key: "_id", Value: 1}}},
		{Keys: bson.D{{Key: "authorId", Value: 1}}},
		{Keys: bson.D{{Key: "comments.authorId", Value: 1}}},
	})
	return err
}

func (s *MongoStore) CreateAuthor(ctx context.Context, a Author) error {
	_, err := s.db.Collection("authors").InsertOne(ctx, authorDoc{ID: a.ID, Name: a.Name})
	return err
}

// authorName reads an author's name, to copy it into a note or a comment.
func (s *MongoStore) authorName(ctx context.Context, id string) (string, error) {
	var a authorDoc
	err := s.db.Collection("authors").FindOne(ctx, bson.D{{Key: "_id", Value: id}}).Decode(&a)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return "", ErrNotFound
	}
	return a.Name, err
}

func (s *MongoStore) CreateNote(ctx context.Context, n Note) error {
	name, err := s.authorName(ctx, n.AuthorID)
	if err != nil {
		return err
	}
	tags := n.Tags
	if tags == nil {
		tags = []string{}
	}
	_, err = s.db.Collection("notes").InsertOne(ctx, noteDoc{
		ID: n.ID, AuthorID: n.AuthorID, AuthorName: name, Title: n.Title, Body: n.Body,
		Tags: tags, Created: n.Created, Comments: []commentDoc{},
	})
	return err
}

func (s *MongoStore) AddComment(ctx context.Context, c Comment) error {
	name, err := s.authorName(ctx, c.AuthorID)
	if err != nil {
		return err
	}
	doc := commentDoc{ID: c.ID, AuthorID: c.AuthorID, AuthorName: name, Text: c.Text, Created: c.Created}
	res, err := s.db.Collection("notes").UpdateOne(ctx, bson.D{{Key: "_id", Value: c.NoteID}},
		bson.D{{Key: "$push", Value: bson.D{{Key: "comments", Value: bson.D{
			{Key: "$each", Value: []commentDoc{doc}},
			{Key: "$sort", Value: bson.D{{Key: "created", Value: 1}, {Key: "_id", Value: 1}}},
		}}}}})
	if err != nil {
		return err
	}
	if res.MatchedCount == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *MongoStore) NotePage(ctx context.Context, noteID string) (NotePage, error) {
	var d noteDoc
	err := s.db.Collection("notes").FindOne(ctx, bson.D{{Key: "_id", Value: noteID}}).Decode(&d)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return NotePage{}, ErrNotFound
	}
	if err != nil {
		return NotePage{}, err
	}
	p := NotePage{
		Note:       Note{ID: d.ID, AuthorID: d.AuthorID, Title: d.Title, Body: d.Body, Tags: d.Tags, Created: d.Created},
		AuthorName: d.AuthorName,
	}
	for _, c := range d.Comments {
		p.Comments = append(p.Comments, PageComment{ID: c.ID, AuthorID: c.AuthorID, AuthorName: c.AuthorName, Text: c.Text, Created: c.Created})
	}
	return p, nil
}

func (s *MongoStore) NotesByTag(ctx context.Context, tag string, limit int) ([]NoteSummary, error) {
	cur, err := s.db.Collection("notes").Find(ctx, bson.D{{Key: "tags", Value: tag}}, options.Find().
		SetSort(bson.D{{Key: "created", Value: -1}, {Key: "_id", Value: 1}}).
		SetLimit(int64(limit)).
		SetProjection(bson.D{{Key: "title", Value: 1}, {Key: "authorId", Value: 1}, {Key: "authorName", Value: 1}, {Key: "created", Value: 1}}))
	if err != nil {
		return nil, err
	}
	var docs []noteDoc
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	notes := []NoteSummary{}
	for _, d := range docs {
		notes = append(notes, NoteSummary{ID: d.ID, Title: d.Title, AuthorID: d.AuthorID, AuthorName: d.AuthorName, Created: d.Created})
	}
	return notes, nil
}

// RenameAuthor changes the author's own document, then every copy of the name: on their notes, and
// on their comments, wherever those are.
func (s *MongoStore) RenameAuthor(ctx context.Context, authorID, name string) error {
	res, err := s.db.Collection("authors").UpdateOne(ctx, bson.D{{Key: "_id", Value: authorID}},
		bson.D{{Key: "$set", Value: bson.D{{Key: "name", Value: name}}}})
	if err != nil {
		return err
	}
	if res.MatchedCount == 0 {
		return ErrNotFound
	}
	notes := s.db.Collection("notes")
	_, err = notes.UpdateMany(ctx, bson.D{{Key: "authorId", Value: authorID}},
		bson.D{{Key: "$set", Value: bson.D{{Key: "authorName", Value: name}}}})
	if err != nil {
		return err
	}
	_, err = notes.UpdateMany(ctx, bson.D{{Key: "comments.authorId", Value: authorID}},
		bson.D{{Key: "$set", Value: bson.D{{Key: "comments.$[c].authorName", Value: name}}}},
		options.UpdateMany().SetArrayFilters([]any{bson.D{{Key: "c.authorId", Value: authorID}}}))
	return err
}

func (s *MongoStore) TagCounts(ctx context.Context) (map[string]int, error) {
	cur, err := s.db.Collection("notes").Aggregate(ctx, mongo.Pipeline{
		{{Key: "$unwind", Value: "$tags"}},
		{{Key: "$group", Value: bson.D{{Key: "_id", Value: "$tags"}, {Key: "n", Value: bson.D{{Key: "$sum", Value: 1}}}}}},
	})
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Tag string `bson:"_id"`
		N   int    `bson:"n"`
	}
	if err := cur.All(ctx, &rows); err != nil {
		return nil, err
	}
	counts := map[string]int{}
	for _, r := range rows {
		counts[r.Tag] = r.N
	}
	return counts, nil
}
